# CyberHub — Smart Appliance Repair & Fleet Operations Platform

Full-stack operations dashboard, AI diagnostics & Copilot backend, and mobile companion app.

## Project Structure
- `client/` — React + Vite Operations Dashboard
- `backend/` — FastAPI backend (Auth/RBAC, Diagnostics, Shared RAG, Copilot, Chat Assist, Reports, Membership)
- `Cyber_App/` — Expo / React Native customer & technician mobile app
- `supabase/migrations/` — Idempotent PostgreSQL / Supabase schema migrations
- `scripts/` — Security & guardrail scripts

## Prerequisites
- **Node.js** 18+ and **npm**
- **Python** 3.10+
- **Supabase** project (URL, anon key, and service-role key)

## 1. Environment Setup
Create `backend/.env` (never commit `.env`):
```env
SUPABASE_URL=https://<your-project>.supabase.co
SUPABASE_KEY=<your-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
```
Create `client/.env`:
```env
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-key>
VITE_API_BASE_URL=http://localhost:8000
```

## 2. Database Migrations
Apply the SQL files in `supabase/migrations/` (including `20261130_membership_and_tech_attributes.sql` and `20261130120000_ai_platform_f1_to_f7.sql`) via Supabase CLI or SQL Editor:
```powershell
supabase db push
```

## 3. Backend Setup & Run (`backend/requirements.txt`)
```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload --port 8000
```

## 4. Web Dashboard Setup & Run (`client/`)
```powershell
cd client
npm install
npm run dev
```

## 5. Mobile App Setup & Run (`Cyber_App/`)
```powershell
cd Cyber_App
npm install
npx expo start
```

## 6. Running Tests & Checks
```powershell
# Backend tests & AI evaluation harness
.venv\Scripts\python.exe -m pytest backend\tests\test_auth_rbac.py backend\tests\test_ai_governance.py
.venv\Scripts\python.exe backend\scripts\run_ai_eval.py

# Client tests & production build + secret check
npm --prefix client test
npm --prefix client run build
```
