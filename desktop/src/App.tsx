import { useState, useEffect, useRef } from 'react';
import { Settings, Mic, Send } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import './index.css';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  speaker: string;
}

function App() {
  const [showConfig, setShowConfig] = useState(false);
  const [resumeText, setResumeText] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  
  const [isConnected, setIsConnected] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [interimTranscript, setInterimTranscript] = useState<{data: string, speaker: string} | null>(null);
  const [accumulatedTranscript, setAccumulatedTranscript] = useState('');
  
  const [streamingText, setStreamingText] = useState(''); // FOR REAL-TIME STREAMING
  const [isThinking, setIsThinking] = useState(false);
  const [manualQuestion, setManualQuestion] = useState('');

  const ws = useRef<WebSocket | null>(null);
  const rawJsonBuffer = useRef<string>('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [chatHistory, interimTranscript, accumulatedTranscript, streamingText, isThinking]);

  const streamingTextRef = useRef(''); // Bypass typical closure scoping in WS callbacks
  
  const updateStreamingText = (val: string) => {
    streamingTextRef.current = val;
    setStreamingText(val);
  };
  
  useEffect(() => {
    let unmounted = false;
    let reconnectTimeout: ReturnType<typeof setTimeout>;

    const connectWebSocket = () => {
      if (unmounted) return;
      ws.current = new WebSocket('ws://127.0.0.1:8000/ws');
      
      ws.current.onopen = () => setIsConnected(true);
      
      ws.current.onclose = () => {
        setIsConnected(false);
        if (!unmounted) {
          reconnectTimeout = setTimeout(connectWebSocket, 3000);
        }
      };
      
      ws.current.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'interim_transcript') {
            setInterimTranscript({data: msg.data, speaker: msg.speaker});
          } else if (msg.type === 'transcript') {
            setInterimTranscript(null);
            setAccumulatedTranscript(prev => prev ? prev + " " + msg.data : msg.data);
          } else if (msg.type === 'question') {
            setInterimTranscript(null);
            setAccumulatedTranscript('');
            setChatHistory(prev => [...prev, { id: Date.now().toString() + Math.random(), role: 'user', content: msg.data, speaker: msg.speaker }]);
            setIsThinking(true);
            updateStreamingText('');
            rawJsonBuffer.current = '';
          } else if (msg.type === 'llm_chunk') {
            setIsThinking(false);
            rawJsonBuffer.current += msg.data;
            
            const buffer = rawJsonBuffer.current;
            const startIdx = buffer.indexOf('"sample_answer":');
            if (startIdx !== -1) {
              let afterStart = buffer.substring(startIdx + 16).trim();
              if (afterStart.startsWith('"')) {
                let text = afterStart.substring(1);
                const endMatch = text.match(/",\\s*"coding_hint"/);
                if (endMatch) {
                  text = text.substring(0, endMatch.index);
                } else if (text.endsWith('"}') || text.endsWith('"\\n}')) {
                  text = text.replace(/"\\s*}$/, '');
                } else if (text.endsWith('"')) {
                  text = text.slice(0, -1);
                }
                const unescaped = text.replace(/\\\\n/g, '\\n').replace(/\\\\"/g, '"').replace(/\\\\\\\\/g, '\\\\');
                updateStreamingText(unescaped);
              }
            }
          } else if (msg.type === 'stream_end') {
            setIsThinking(false);
            try {
              const parsed = JSON.parse(rawJsonBuffer.current);
              if (parsed.error) {
                setChatHistory(prev => [...prev, { id: Date.now().toString() + Math.random(), role: 'assistant', content: `**System Error:** ${parsed.error}`, speaker: 'System Alert' }]);
              } else {
                let finalMarkdown = parsed.sample_answer || '';
                if (parsed.talking_points && parsed.talking_points.length > 0) {
                  finalMarkdown += '\\n\\n**Talking Points:**\\n' + parsed.talking_points.map((p: string) => `- ${p}`).join('\\n');
                }
                if (parsed.coding_hint) {
                  finalMarkdown += `\\n\\n**Logic:** ${parsed.coding_hint}`;
                }
                setChatHistory(prev => [...prev, { id: Date.now().toString() + Math.random(), role: 'assistant', content: finalMarkdown, speaker: 'AI Copilot' }]);
              }
            } catch (e) {
              if (streamingTextRef.current) {
                 setChatHistory(prev => [...prev, { id: Date.now().toString() + Math.random(), role: 'assistant', content: streamingTextRef.current, speaker: 'AI Copilot' }]);
              } else if (rawJsonBuffer.current) {
                 setChatHistory(prev => [...prev, { id: Date.now().toString() + Math.random(), role: 'assistant', content: rawJsonBuffer.current, speaker: 'AI Copilot (Raw)' }]);
              }
            }
            updateStreamingText('');
            rawJsonBuffer.current = '';
          }
        } catch (e) {
          console.error("Message parse error", e);
        }
      };
    };

    connectWebSocket();

    return () => {
      unmounted = true;
      clearTimeout(reconnectTimeout);
      if (ws.current) {
        ws.current.onclose = null; // Prevent reconnect
        ws.current.close();
      }
    };
  }, []);



  const handleSaveConfig = async () => {
    try {
      await fetch('http://127.0.0.1:8000/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resume_text: resumeText,
          job_description: jobDescription
        })
      });
      setShowConfig(false);
    } catch (e) {
      alert("Failed to save config. Is backend running?");
    }
  };

  const toggleRecording = () => {
    if (ws.current && isConnected) {
      const action = isRecording ? 'stop' : 'start';
      ws.current.send(JSON.stringify({ action }));
      setIsRecording(!isRecording);
      if (isRecording) {
        setIsThinking(false);
        updateStreamingText('');
      } else {
        setAccumulatedTranscript('');
      }
    }
  };

  const handleManualSubmit = () => {
    if (ws.current && isConnected && manualQuestion.trim() !== '' && !isThinking) {
      ws.current.send(JSON.stringify({ action: 'manual_question', text: manualQuestion }));
      
      setInterimTranscript(null);
      setIsThinking(true);
      updateStreamingText('');
      rawJsonBuffer.current = '';
      setManualQuestion('');
    }
  };

  return (
    <div className="app-container">
      <div className="drag-handle">
        <div className="drag-bar"></div>
      </div>
      
      <header>
        <h1>Interview Copilot</h1>
        <div className="status-container">
          <div className="status-badge" onClick={() => setShowConfig(!showConfig)} style={{cursor: 'pointer'}}>
            <div className={`status-dot ${isConnected ? (isRecording ? 'active' : 'connected') : ''}`}></div>
            {isConnected ? (isRecording ? 'Listening Mode' : 'Ready') : 'Disconnected'}
            <Settings size={16} style={{marginLeft: 8}} />
          </div>
        </div>
      </header>

      {showConfig ? (
        <div className="content-area fade-in">
          <h2 className="section-title">Interview Context</h2>
          <div className="form-group">
            <label>Candidate Resume</label>
            <textarea 
              value={resumeText} 
              onChange={(e) => setResumeText(e.target.value)}
              placeholder="Paste items from resume..." 
            />
          </div>
          <div className="form-group">
            <label>Job Description (JD)</label>
            <textarea 
              value={jobDescription} 
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste JD details..." 
            />
          </div>
          <button className="btn" onClick={handleSaveConfig}>Save & Start Bot</button>
        </div>
      ) : (
        <div className="chat-layout fade-in">
          <div className="chat-window">
            {chatHistory.length === 0 && !streamingText && !interimTranscript && !accumulatedTranscript && !isThinking ? (
              <div className="empty-state">
                <Mic size={48} className="empty-icon" />
                <p>Ready to assist. Start recording or type a question.</p>
              </div>
            ) : (
              <div className="messages-list">
                {chatHistory.map((msg) => (
                  <div key={msg.id} className={`message-wrapper ${msg.role}`}>
                    <div className="message-speaker">{msg.speaker}</div>
                    <div className="message-bubble">
                      <ReactMarkdown>{msg.content}</ReactMarkdown>
                    </div>
                  </div>
                ))}

                {/* Streamed Interim Transcript (User) */}
                {interimTranscript && (
                  <div className="message-wrapper user interim">
                    <div className="message-speaker">{interimTranscript.speaker.toUpperCase()} (Hearing...)</div>
                    <div className="message-bubble">{interimTranscript.data}</div>
                  </div>
                )}

                {/* Accumulated Final Transcript */}
                {accumulatedTranscript && (
                  <div className="message-wrapper user">
                    <div className="message-speaker">INTERVIEWER (Captured)</div>
                    <div className="message-bubble">{accumulatedTranscript}</div>
                  </div>
                )}

                {/* AI Thinking State */}
                {isThinking && (
                  <div className="message-wrapper assistant">
                    <div className="message-speaker">AI Copilot</div>
                    <div className="message-bubble thinking-bubble">
                      <span className="loader"></span> Thinking...
                    </div>
                  </div>
                )}

                {/* Streaming Assistant Response */}
                {streamingText && (
                  <div className="message-wrapper assistant">
                    <div className="message-speaker">AI Copilot</div>
                    <div className="message-bubble">
                      <ReactMarkdown>{streamingText}</ReactMarkdown>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          <div className="input-area">
            <div className="input-row">
              <input
                type="text"
                value={manualQuestion}
                onChange={(e) => setManualQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleManualSubmit(); }}
                placeholder="Message AI..."
                className="chat-input"
                disabled={isThinking}
              />
              <button 
                className="btn-send" 
                onClick={handleManualSubmit} 
                disabled={!isConnected || !manualQuestion.trim() || isThinking}
              >
                <Send size={18} />
              </button>
            </div>
            
            <button 
              className={`btn ${isRecording ? 'btn-stop' : 'btn-start'}`} 
              onClick={toggleRecording}
            >
              {isRecording ? <div className="loader small-loader" /> : <Mic size={16}/>}
              {isRecording ? 'Stop Session' : 'Start Session'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
