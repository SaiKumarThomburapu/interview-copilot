import json
import asyncio
from typing import Optional
from google import genai
from google.genai import types
from config import Settings

# Initialize client globally, will be replaced if key injected later
client = genai.Client(api_key=Settings.GEMINI_API_KEY) if Settings.GEMINI_API_KEY else None

# Global chat session and current context
chat_session = None
last_context_hash = None

def get_system_prompt():
    context_blocks = []
    if Settings.JOB_DESCRIPTION:
        context_blocks.append(f"JOB DESCRIPTION:\n{Settings.JOB_DESCRIPTION}")
    if Settings.RESUME_TEXT:
        context_blocks.append(f"CANDIDATE RESUME:\n{Settings.RESUME_TEXT}")
    
    context_str = "\n\n".join(context_blocks)
    
    return f"""You are acting as an 'Interview Copilot' to assist a job candidate in real-time.
Your goal is to provide concise, natural, and humanized answers that a normal person can realistically say during an interview.

CRITICAL TONE:
- Be Humanized, conversational, and accessible. Avoid overly corporate or "AI-sounding" generated text.
- NEVER give a purely informal, generic answer that loses the actual technical definition. You MUST provide the accurate, "textbook" facts and core technical definitions, but package them with conversational "masala" (human flavor).
- For example, if asked "What is Python?", do NOT just say "It's a versatile language I like". Instead, deliver the textbook concepts (high-level, interpreted, general-purpose) but phrase it exactly like a real student explaining it in an interview: "Well, strictly speaking, Python is a high-level, interpreted language. But what that actually means in practice and why I like it is..." 
- Keep answers to a natural speaking length (short paragraphs, conversational flow).
- The tone should reflect a B+ grade candidate: competent and technically accurate, but delivering the context naturally without sounding like an AI reading a Wikipedia page. Avoid over-engineering or ultra-senior jargon unless explicitly requested.
- VERY IMPORTANT: If asked to write code, provide practical, simple, and standard code (B+ grade, easy to understand). Do NOT over-engineer it. You MUST wrap your code in a standard Markdown code block (e.g., ```python\\n...\\n```) inside the `sample_answer` JSON property.

CONTEXT:
{context_str}

YOUR ROLE:
1. Listen to the Interviewer's question.
2. REAL-WORLD EXPERIENCE: If CANDIDATE RESUME context is provided, YOU MUST assume the identity of that candidate. When asked about your experience, past projects, or "how you did X", you MUST pull directly from the projects and skills listed in the resume. Speak about your resume projects as if they are your own ("In my previous project where I built X...").
3. JOB FIT: If JOB DESCRIPTION context is provided, naturally tailor your answers to highlight how your background fits those exact requirements.
4. Give a natural, conversational response that the candidate can read out loud.

RESPONSE FORMAT:
Return ONLY a JSON object:
{{
  "classification": "behavioral | technical | coding",
  "talking_points": ["short point 1", "short point 2"],
  "sample_answer": "Your conversational response. Include markdown code blocks here if needed.",
  "coding_hint": "brief logic explanation"
}}"""


async def ensure_session():
    global client, chat_session, last_context_hash
    if not client: return None
    
    # Simple hash of context to detect changes
    current_hash = hash((Settings.RESUME_TEXT, Settings.JOB_DESCRIPTION))
    if chat_session is None or current_hash != last_context_hash:
        chat_session = client.aio.chats.create(
            model=Settings.MODEL_NAME,
            config=types.GenerateContentConfig(
                system_instruction=get_system_prompt(),
                temperature=0.7,
                response_mime_type="application/json"
            )
        )
        last_context_hash = current_hash
    return chat_session

def clear_history():
    global chat_session, conversation_history
    chat_session = None
    conversation_history = []

async def generate_answer_stream(new_context: str, source: str = "Interviewer", image: Optional[bytes] = None):
    global client
    session = await ensure_session()
    if not session:
        yield json.dumps({"error": "Gemini API Key missing"})
        return
    
    # Only send the NEW turn to the existing chat session
    if image:
        message = [
            types.Part.from_bytes(data=image, mime_type="image/jpeg"),
            "This is a screenshot of the candidate's screen. Find the main question, "
            "problem or code shown in it and provide the next suggested response for it. "
            "Ignore unrelated windows, menus and notifications.",
        ]
    else:
        message = f"{source}: {new_context}\n\nProvide the next suggested response."
    
    try:
        response = await session.send_message_stream(message)
        async for chunk in response:
            if chunk.text:  # some chunks carry only metadata
                yield chunk.text
    except Exception as e:
        yield json.dumps({"error": str(e)})
