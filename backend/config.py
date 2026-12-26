from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Optional

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file='.env', env_file_encoding='utf-8', extra='ignore')

    GEMINI_API_KEY: Optional[str] = None
    DEEPGRAM_API_KEY: Optional[str] = None
    HF_TOKEN: Optional[str] = None
    MODEL_NAME: str = "gemini-3.5-flash-lite"  # Using flash for low latency by default
    
    # Context Data
    RESUME_TEXT: Optional[str] = None
    JOB_DESCRIPTION: Optional[str] = None
    
    # Whisper Settings
    WHISPER_MODEL: str = "base.en" # "base.en" or "small.en" for speed
    COMPUTE_TYPE: str = "int8"
    
Settings = Settings()
