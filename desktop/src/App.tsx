import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Settings, Mic, Send, Camera } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import './index.css';
import { adjustWindow, onScreenCaptured, requestScreenCapture } from './electron';
import { SCROLL_STEP, SHORTCUTS } from './shortcuts';

type View = 'chat' | 'config' | 'help';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  speaker: string;
}

function App() {
  const [view, setView] = useState<View>('chat');
  const [configError, setConfigError] = useState('');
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
  const chatWindowRef = useRef<HTMLDivElement>(null);
  const helpRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const resumeRef = useRef<HTMLTextAreaElement>(null);

  // Follow new messages only while the user is at the bottom, so scrolling up
  // to re-read an answer is not undone by the next streamed chunk.
  const followRef = useRef(true);
  const lastScrollTop = useRef(0);

  const handleChatScroll = () => {
    const el = chatWindowRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 8) {
      followRef.current = true;
    } else if (el.scrollTop < lastScrollTop.current) {
      followRef.current = false;
    }
    lastScrollTop.current = el.scrollTop;
  };

  useLayoutEffect(() => {
    const el = chatWindowRef.current;
    if (!el) return;
    el.scrollTop = followRef.current ? el.scrollHeight : lastScrollTop.current;
  }, [view, chatHistory, interimTranscript, accumulatedTranscript, streamingText, isThinking]);

  // Put the caret where typing is expected, without needing a click.
  useEffect(() => {
    const focusDefault = () => {
      if (view === 'chat') chatInputRef.current?.focus();
      else if (view === 'config') resumeRef.current?.focus();
    };
    const onWindowFocus = () => {
      if (!document.activeElement || document.activeElement === document.body) focusDefault();
    };
    focusDefault();
    window.addEventListener('focus', onWindowFocus);
    return () => window.removeEventListener('focus', onWindowFocus);
  }, [view]);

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
    setConfigError('');
    try {
      await fetch('http://127.0.0.1:8000/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resume_text: resumeText,
          job_description: jobDescription
        })
      });
      setView('chat');
    } catch {
      setConfigError('Failed to save. Is the backend running?');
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
      followRef.current = true;
    }
  };

  const handleScreenCaptured = (image: string | null) => {
    if (isThinking || streamingText) return; // an answer is already on its way
    if (!image || !ws.current || !isConnected) {
      const reason = image ? 'The backend is not connected.' : 'Could not capture the screen.';
      setChatHistory(prev => [...prev, { id: crypto.randomUUID(), role: 'assistant', content: `**Screen capture:** ${reason}`, speaker: 'System Alert' }]);
      return;
    }
    ws.current.send(JSON.stringify({ action: 'screen_question', image }));
    setIsThinking(true);
    updateStreamingText('');
    rawJsonBuffer.current = '';
    followRef.current = true;
  };

  // Re-subscribed on every render so the handler always sees current state.
  useEffect(() => onScreenCaptured(handleScreenCaptured));

  const toggleView = (target: View) => setView(current => (current === target ? 'chat' : target));

  // Scrolls the chat or the shortcut list. Returns false for any other key.
  const handleScrollKey = (e: KeyboardEvent): boolean => {
    const el = view === 'chat' ? chatWindowRef.current : view === 'help' ? helpRef.current : null;
    if (!el || e.altKey || e.shiftKey) return false;
    const page = el.clientHeight * 0.85;

    if (e.ctrlKey) {
      if (e.key === 'Home') el.scrollTo({ top: 0 });
      else if (e.key === 'End') el.scrollTo({ top: el.scrollHeight });
      else return false;
      return true;
    }
    if (e.key === 'ArrowUp') el.scrollBy({ top: -SCROLL_STEP });
    else if (e.key === 'ArrowDown') el.scrollBy({ top: SCROLL_STEP });
    else if (e.key === 'PageUp') el.scrollBy({ top: -page });
    else if (e.key === 'PageDown') el.scrollBy({ top: page });
    else return false;
    return true;
  };

  const handleShortcut = (e: KeyboardEvent): boolean => {
    const ctrlOnly = e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;

    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.startsWith('Arrow')) {
      adjustWindow(e.shiftKey ? 'resize' : 'move', e.key);
      return true;
    }
    if (ctrlOnly && e.key.toLowerCase() === 'l') {
      if (!e.repeat) toggleRecording();
      return true;
    }
    if (ctrlOnly && e.key === ',') {
      if (!e.repeat) toggleView('config');
      return true;
    }
    if (e.key === 'F1') {
      if (!e.repeat) toggleView('help');
      return true;
    }
    if (ctrlOnly && e.key === 'Enter' && view === 'config') {
      if (!e.repeat) handleSaveConfig();
      return true;
    }
    if (e.key === 'Escape') {
      if (view === 'chat') chatInputRef.current?.focus();
      else setView('chat');
      return true;
    }
    return handleScrollKey(e);
  };

  // Re-subscribed on every render so the handler always sees current state.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.isComposing && handleShortcut(e)) e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="app-container">
      <div className="drag-handle">
        <div className="drag-bar"></div>
      </div>
      
      <header>
        <h1>Interview Copilot</h1>
        <div className="status-container">
          <button type="button" className="status-badge" onClick={() => toggleView('config')} title="Settings (Ctrl+,)">
            <div className={`status-dot ${isConnected ? (isRecording ? 'active' : 'connected') : ''}`}></div>
            {isConnected ? (isRecording ? 'Listening Mode' : 'Ready') : 'Disconnected'}
            <Settings size={16} style={{marginLeft: 8}} />
          </button>
        </div>
      </header>

      {view === 'help' ? (
        <div className="content-area fade-in" ref={helpRef}>
          <h2 className="section-title">Keyboard Shortcuts (Esc to close)</h2>
          <dl className="shortcut-list">
            {SHORTCUTS.map(({ keys, action }) => (
              <div key={keys} className="shortcut-row">
                <dt><kbd>{keys}</kbd></dt>
                <dd>{action}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : view === 'config' ? (
        <div className="content-area fade-in">
          <h2 className="section-title">Interview Context</h2>
          <div className="form-group">
            <label htmlFor="resume">Candidate Resume</label>
            <textarea 
              id="resume"
              ref={resumeRef}
              value={resumeText} 
              onChange={(e) => setResumeText(e.target.value)}
              placeholder="Paste items from resume..." 
            />
          </div>
          <div className="form-group">
            <label htmlFor="job-description">Job Description (JD)</label>
            <textarea 
              id="job-description"
              value={jobDescription} 
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste JD details..." 
            />
          </div>
          <button className="btn btn-start" onClick={handleSaveConfig}>Save & Start Bot <kbd>Ctrl+Enter</kbd></button>
          {configError && <p className="form-error" role="alert">{configError}</p>}
        </div>
      ) : (
        <div className="chat-layout fade-in">
          <div className="chat-window" ref={chatWindowRef} onScroll={handleChatScroll}>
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
              </div>
            )}
          </div>

          <div className="input-area">
            <div className="input-row">
              <input
                ref={chatInputRef}
                type="text"
                value={manualQuestion}
                onChange={(e) => setManualQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleManualSubmit(); }}
                placeholder="Message AI..."
                className="chat-input"
              />
              <button 
                type="button"
                className="btn-send" 
                onClick={requestScreenCapture} 
                disabled={!isConnected || isThinking || !!streamingText}
                title="Capture screen (Ctrl+Shift+Enter)"
                aria-label="Capture screen and ask AI"
              >
                <Camera size={18} />
              </button>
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
              <kbd>Ctrl+L</kbd>
            </button>
            <p className="shortcut-hint">Ctrl+Shift+Enter capture screen &middot; Up/Down scroll &middot; Ctrl+, settings &middot; F1 all shortcuts</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
