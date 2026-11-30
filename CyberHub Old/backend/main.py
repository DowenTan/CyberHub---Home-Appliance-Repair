import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routers import price_settings, analytics, technicians, smart_orders

app = FastAPI(title="CyberHub Admin API")

# Vite serves on 5173 by default; add your deployed URL via CORS_ORIGINS="https://a.com,https://b.com"
origins = ["http://localhost:3000", "http://localhost:5173", "http://127.0.0.1:5173"]
origins += [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    # any localhost port (Vite switches to 5174, 5175... when 5173 is busy)
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register dashboard modules
app.include_router(price_settings.router)
app.include_router(analytics.router)
app.include_router(technicians.router)
app.include_router(smart_orders.router)

# The AI Copilot needs langchain + a running Ollama model; skip it if they are not installed.
try:
    from routers import ai_copilot
    app.include_router(ai_copilot.router)
except ImportError as exc:
    print(f"[warn] AI Copilot router not loaded: {exc}")

@app.get("/")
def health_check():
    return {"status": "CyberHub Backend Online"}
