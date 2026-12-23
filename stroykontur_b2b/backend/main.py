import json
import os
import hashlib
import hmac
import base64
import time
import secrets
import re
from datetime import datetime
from typing import Optional, List
from fastapi import FastAPI, HTTPException, Depends, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from backend.database import get_db, init_db

app = FastAPI(title="СТРОЙКОНТУР B2B API", version="2.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o for o in os.getenv("STROYKONTUR_CORS", "").split(",") if o],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

DEMO = os.getenv("STROYKONTUR_DEMO", "1") != "0"
_DEMO_AUTH = secrets.token_urlsafe(32)
DEMO_PASSWORD = "DemoPass2026!"
DEMO_USERS = [
    ("architect", "Демо-бюро «Контур-Проект»", "7700000001", "Анна Демо", "demo-architect@stroykontur.demo",
     "Санкт-Петербург", "Жилые комплексы, ПД и РД", "Демонстрационная учётная запись архитектурного бюро.",
     "Жилой квартал «Демо-Набережная»", 48000, "ПД + РД", 2025),
    ("developer", "Демо-девелопмент", "7700000002", "Игорь Демо", "demo-developer@stroykontur.demo",
     "Москва", "Жилая застройка", "Демонстрационная учётная запись застройщика.",
     "ЖК «Демо-Парк»", 72000, "Строительство", 2026),
]

def seed_demo():
    conn = get_db()
    cur = conn.cursor()
    for role, name, inn, contact, email, city, spec, desc, ptitle, parea, pstage, pyear in DEMO_USERS:
        if cur.execute("SELECT 1 FROM accounts WHERE email = ?", (email,)).fetchone():
            continue
        now = datetime.now().isoformat(timespec="seconds")
        cur.execute("INSERT INTO accounts (role, company_name, inn, contact_name, email, password_hash, status, created_at, city, specialization, website_url, description) VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, '', ?)",
                    (role, name, inn, contact, email, _password_hash(DEMO_PASSWORD), now, city, spec, desc))
        aid = cur.lastrowid
        if role == "architect":
            cur.execute("""INSERT INTO bureaus (name, city, sro, founded, staff_count, specialization, stages, min_budget_mln, rate_per_sqm, rating_overall, m_deadlines, m_expertise, m_bim, m_budget, m_law, projects_done, active_contracts, description, cover_image, website_url, portfolio_json, status, account_id)
                           VALUES (?, ?, 'Не указано', 0, 0, ?, 'ПД, РД', 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, ?, '', '', '[]', 'approved', ?)""", (name, city, spec, desc, aid))
        else:
            cur.execute("""INSERT INTO developers (name, inn, city, segment, volume_sqm, rating_overall, m_payment, m_tz_clarity, m_copyright, m_arbitration, completed_objects, avg_delay_days, description, status, account_id, website_url, portfolio_json)
                           VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 1, 0, ?, 'approved', ?, '', '[]')""", (name, inn, city, spec, desc, aid))
        cur.execute("INSERT INTO account_projects (account_id, role, title, description, city, area_sqm, stage, year, image_data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?)",
                    (aid, role, ptitle, "Демонстрационный проект.", city, parea, pstage, pyear, now))
    conn.commit()
    conn.close()

@app.on_event("startup")
def startup():
    init_db()
    if DEMO:
        seed_demo()

_hits = {}
def _throttle(key: str, limit: int = 8, window: int = 300):
    now = time.time()
    h = [t for t in _hits.get(key, []) if now - t < window]
    if len(h) >= limit:
        raise HTTPException(status_code=429, detail="Слишком много попыток. Повторите позже.")
    h.append(now)
    _hits[key] = h

def _clean_url(v: str) -> str:
    v = (v or "").strip()
    if v and not re.match(r"^https?://[^\s<>\"']+$", v, re.I):
        raise HTTPException(status_code=400, detail="Сайт должен начинаться с http:// или https://")
    return v

def _password_hash(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 310000)
    return base64.urlsafe_b64encode(salt + digest).decode("ascii")

def _password_matches(password: str, encoded: str) -> bool:
    try:
        raw = base64.urlsafe_b64decode(encoded.encode("ascii"))
        salt, expected = raw[:16], raw[16:]
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 310000)
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False

def _token_secret() -> bytes:
    secret = os.getenv("STROYKONTUR_AUTH_SECRET", "")
    if len(secret) < 32 and DEMO:
        secret = _DEMO_AUTH
    if len(secret) < 32:
        raise HTTPException(status_code=503, detail="Секрет авторизации не настроен. Установите STROYKONTUR_AUTH_SECRET (не менее 32 символов).")
    return secret.encode("utf-8")

def _issue_token(account_id: int) -> str:
    expires = int(time.time()) + 60 * 60 * 12
    payload = f"{account_id}.{expires}".encode("ascii")
    signature = hmac.new(_token_secret(), payload, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(payload + b"." + signature).decode("ascii")

def _account_from_token(authorization: str | None):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Требуется вход в систему")
    try:
        raw = base64.urlsafe_b64decode(authorization[7:].encode("ascii"))
        account_part, expires_part, signature = raw.split(b".", 2)
        payload = account_part + b"." + expires_part
        expected = hmac.new(_token_secret(), payload, hashlib.sha256).digest()
        if not hmac.compare_digest(signature, expected) or int(expires_part) < int(time.time()):
            raise ValueError("invalid token")
        account_id = int(account_part)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Недействительная или просроченная сессия")
    conn = get_db()
    row = conn.execute("SELECT id, role, company_name, inn, contact_name, email, status FROM accounts WHERE id = ?", (account_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(status_code=401, detail="Учётная запись не найдена")
    return dict(row)

def require_account(authorization: str | None = Header(default=None)):
    return _account_from_token(authorization)

def require_active_user(user: dict = Depends(require_account)):
    if user["status"] != "approved":
        raise HTTPException(status_code=403, detail="Доступ ожидает одобрения администратора")
    return user

def require_admin(request: Request, x_admin_token: str | None = Header(default=None)):
    # Административный доступ закрыт и в демо-режиме.
    configured = os.getenv("STROYKONTUR_ADMIN_TOKEN", "")
    if len(configured) < 32 or not x_admin_token or not hmac.compare_digest(x_admin_token.encode(), configured.encode()):
        _throttle("admin:" + (request.client.host if request.client else "?"), 10, 600)
        raise HTTPException(status_code=403, detail="Доступ к административному разделу запрещён")
    return True

class AccountRegister(BaseModel):
    role: str
    company_name: str = Field(min_length=2, max_length=180)
    inn: str = Field(min_length=10, max_length=12)
    contact_name: str = Field(min_length=2, max_length=120)
    email: str
    password: str = Field(min_length=10, max_length=128)
    city: str = Field(default='', max_length=120)
    specialization: str = Field(default='', max_length=240)
    website_url: str = Field(default='', max_length=300)
    description: str = Field(default='', max_length=2000)

class AccountLogin(BaseModel):
    email: str
    password: str

class ProfileUpdate(BaseModel):
    company_name: str = Field(min_length=2, max_length=180)
    contact_name: str = Field(min_length=2, max_length=120)
    city: str = Field(default='', max_length=120)
    specialization: str = Field(default='', max_length=240)
    website_url: str = Field(default='', max_length=300)
    description: str = Field(default='', max_length=2000)

class ProjectCreate(BaseModel):
    title: str = Field(min_length=2, max_length=180)
    description: str = Field(default='', max_length=2000)
    city: str = Field(default='', max_length=120)
    area_sqm: float = Field(default=0, ge=0, le=100000000)
    stage: str = Field(default='', max_length=120)
    year: int = Field(default=0, ge=0, le=2100)
    image_data: str = Field(default='', max_length=7_000_000)

class ReviewCreate(BaseModel):
    target_type: str = Field(min_length=5, max_length=16)
    target_id: int = Field(gt=0)
    contract_code: str = Field(min_length=1, max_length=60)
    score: float = Field(ge=1, le=10)
    comment: str = Field(min_length=3, max_length=2000)

class LegalAuditCreate(BaseModel):
    contract_type: str = Field(min_length=2, max_length=120)
    summary: str = Field(min_length=10, max_length=2000)

class EstimateRequest(BaseModel):
    area_sqm: float = Field(gt=0, le=10_000_000)
    parking_sqm: float = Field(default=0, ge=0, le=10_000_000)
    building_type: str = "residential"
    stages: List[str] = Field(min_length=1, max_length=5)

def recalculate_target_rating(conn, target_type: str, target_id: int):
    """Пересчитывает индекс на основе метрик профиля и опубликованных отзывов.

    75% — среднее значение заполненных профильных метрик; 25% — средняя
    оценка опубликованных отзывов. Формула не использует старый итоговый
    рейтинг, поэтому повторная модерация не накапливает ошибку округления.
    """
    table_and_metrics = {
        "bureau": ("bureaus", ("m_deadlines", "m_expertise", "m_bim", "m_budget", "m_law")),
        "developer": ("developers", ("m_payment", "m_tz_clarity", "m_copyright", "m_arbitration")),
    }
    if target_type not in table_and_metrics:
        return
    table, metric_columns = table_and_metrics[target_type]
    cur = conn.cursor()
    metrics_sql = ", ".join(metric_columns)
    row = cur.execute(
        f"SELECT {metrics_sql} FROM {table} WHERE id = ?",
        (target_id,)
    ).fetchone()
    if not row:
        return

    values = [float(row[column] or 0) for column in metric_columns]
    available_metrics = [value for value in values if value > 0]
    base_score = sum(available_metrics) / len(available_metrics) if available_metrics else None

    review_row = cur.execute(
        "SELECT AVG(score) AS avg_score FROM reviews WHERE target_type = ? AND target_id = ? AND status = 'approved'",
        (target_type, target_id)
    ).fetchone()
    review_score = float(review_row["avg_score"]) * 10 if review_row and review_row["avg_score"] is not None else None

    if base_score is not None and review_score is not None:
        final_score = base_score * 0.75 + review_score * 0.25
    elif base_score is not None:
        final_score = base_score
    elif review_score is not None:
        final_score = review_score
    else:
        final_score = 0

    cur.execute(
        f"UPDATE {table} SET rating_overall = ? WHERE id = ?",
        (round(final_score, 1), target_id)
    )

@app.post("/api/accounts/register")
def register_account(payload: AccountRegister):
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.rsplit("@", 1)[-1]:
        raise HTTPException(status_code=400, detail="Укажите корректный адрес электронной почты")
    if payload.role not in ("architect", "developer"):
        raise HTTPException(status_code=400, detail="Некорректное направление")
    if not payload.inn.isdigit() or len(payload.inn) not in (10, 12):
        raise HTTPException(status_code=400, detail="ИНН должен содержать 10 или 12 цифр")
    conn = get_db()
    try:
        cur = conn.cursor()
        cur.execute("""INSERT INTO accounts (role, company_name, inn, contact_name, email, password_hash, status, created_at, city, specialization, website_url, description)
                       VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?)""",
                    (payload.role, payload.company_name.strip(), payload.inn, payload.contact_name.strip(),
                     email, _password_hash(payload.password), datetime.now().isoformat(timespec="seconds"),
                     payload.city.strip(), payload.specialization.strip(), _clean_url(payload.website_url), payload.description.strip()))
        account_id = cur.lastrowid
        company = payload.company_name.strip()
        city = payload.city.strip() or "Не указан"
        specialization = payload.specialization.strip() or "Не указана"
        description = payload.description.strip() or "Профиль организации создан при регистрации."
        website = _clean_url(payload.website_url)
        if payload.role == "architect":
            cur.execute("""INSERT INTO bureaus (name, city, sro, founded, staff_count, specialization, stages, min_budget_mln, rate_per_sqm, rating_overall, m_deadlines, m_expertise, m_bim, m_budget, m_law, projects_done, active_contracts, description, cover_image, website_url, portfolio_json, status, account_id)
                         VALUES (?, ?, 'Не указано', 0, 0, ?, 'Не указаны', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?, '', ?, '[]', 'approved', ?)""",
                      (company, city, specialization, description, website, account_id))
        else:
            cur.execute("""INSERT INTO developers (name, inn, city, segment, volume_sqm, rating_overall, m_payment, m_tz_clarity, m_copyright, m_arbitration, completed_objects, avg_delay_days, description, status, account_id, website_url, portfolio_json)
                         VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?, 'approved', ?, ?, '[]')""",
                      (company, payload.inn, city, specialization, description, account_id, website))
        conn.commit()
        user = {"id": account_id, "role": payload.role, "company_name": company, "inn": payload.inn,
                "contact_name": payload.contact_name.strip(), "email": email, "status": "approved"}
        return {"id": account_id, "status": "approved", "access_token": _issue_token(account_id),
                "token_type": "bearer", "user": user,
                "message": "Регистрация завершена. Учётная запись создана, можно переходить в кабинет."}
    except Exception as exc:
        if "UNIQUE" in str(exc):
            raise HTTPException(status_code=409, detail="Учётная запись с такой почтой уже существует")
        raise
    finally:
        conn.close()

@app.post("/api/accounts/login")
def login_account(payload: AccountLogin, request: Request):
    _throttle("login:" + (request.client.host if request.client else "?"))
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.rsplit("@", 1)[-1]:
        raise HTTPException(status_code=400, detail="Укажите корректный адрес электронной почты")
    conn = get_db()
    row = conn.execute("SELECT * FROM accounts WHERE email = ?", (email,)).fetchone()
    conn.close()
    if not row or not _password_matches(payload.password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="Неверная почта или пароль")
    user = {k: row[k] for k in ("id", "role", "company_name", "inn", "contact_name", "email", "status")}
    if user["status"] != "approved":
        return {"status": user["status"], "user": user}
    return {"status": "approved", "access_token": _issue_token(user["id"]), "token_type": "bearer", "user": user}

@app.get("/api/accounts/me")
def account_me(user: dict = Depends(require_account)):
    return user

@app.get("/api/accounts/me/profile")
def get_my_profile(user: dict = Depends(require_active_user)):
    conn = get_db()
    account = conn.execute("SELECT id, role, company_name, inn, contact_name, email, status, city, specialization, website_url, description, created_at FROM accounts WHERE id = ?", (user["id"],)).fetchone()
    table = "bureaus" if user["role"] == "architect" else "developers"
    org = conn.execute(f"SELECT * FROM {table} WHERE account_id = ?", (user["id"],)).fetchone()
    # Backfill organization profile for accounts approved in earlier releases.
    if not org and account:
        cur = conn.cursor()
        if user["role"] == "architect":
            cur.execute("""INSERT INTO bureaus (name, city, sro, founded, staff_count, specialization, stages, min_budget_mln, rate_per_sqm, rating_overall, m_deadlines, m_expertise, m_bim, m_budget, m_law, projects_done, active_contracts, description, cover_image, website_url, portfolio_json, status, account_id)
                         VALUES (?, ?, 'Не указано', 0, 0, ?, 'Не указаны', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?, '', ?, '[]', 'approved', ?)""",
                      (account["company_name"], account["city"] or "Не указан", account["specialization"] or "Не указана", account["description"] or "Новый профиль организации.", account["website_url"] or "", user["id"]))
        else:
            cur.execute("""INSERT INTO developers (name, inn, city, segment, volume_sqm, rating_overall, m_payment, m_tz_clarity, m_copyright, m_arbitration, completed_objects, avg_delay_days, description, status, account_id, website_url, portfolio_json)
                         VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?, 'approved', ?, ?, '[]')""",
                      (account["company_name"], account["inn"], account["city"] or "Не указан", account["specialization"] or "Не указано", account["description"] or "Новый профиль организации.", user["id"], account["website_url"] or ""))
        conn.commit()
        org = conn.execute(f"SELECT * FROM {table} WHERE account_id = ?", (user["id"],)).fetchone()
    projects = [dict(r) for r in conn.execute("SELECT id, title, description, city, area_sqm, stage, year, image_data, created_at FROM account_projects WHERE account_id = ? ORDER BY id DESC", (user["id"],)).fetchall()]
    conn.close()
    return {"account": dict(account) if account else None, "organization": dict(org) if org else None, "projects": projects}

@app.patch("/api/accounts/me/profile")
def update_my_profile(payload: ProfileUpdate, user: dict = Depends(require_active_user)):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("UPDATE accounts SET company_name=?, contact_name=?, city=?, specialization=?, website_url=?, description=? WHERE id=?",
                (payload.company_name.strip(), payload.contact_name.strip(), payload.city.strip(), payload.specialization.strip(), _clean_url(payload.website_url), payload.description.strip(), user["id"]))
    table = "bureaus" if user["role"] == "architect" else "developers"
    cur.execute(f"UPDATE {table} SET name=?, city=?, description=?, website_url=? WHERE account_id=?",
                (payload.company_name.strip(), payload.city.strip() or "Не указан", payload.description.strip(), _clean_url(payload.website_url), user["id"]))
    if user["role"] == "architect":
        cur.execute("UPDATE bureaus SET specialization=? WHERE account_id=?", (payload.specialization.strip(), user["id"]))
    else:
        cur.execute("UPDATE developers SET segment=? WHERE account_id=?", (payload.specialization.strip(), user["id"]))
    conn.commit()
    conn.close()
    return {"status": "updated"}

@app.get("/api/accounts/me/dashboard")
def my_dashboard(user: dict = Depends(require_active_user)):
    architect = user["role"] == "architect"
    table, ttype = ("bureaus", "bureau") if architect else ("developers", "developer")
    conn = get_db()
    acc = dict(conn.execute("SELECT city, specialization, website_url, description, created_at FROM accounts WHERE id = ?", (user["id"],)).fetchone())
    org = conn.execute(f"SELECT * FROM {table} WHERE account_id = ?", (user["id"],)).fetchone()
    org = dict(org) if org else {}
    oid = org.get("id", -1)
    p = conn.execute("SELECT COUNT(*) c, COALESCE(SUM(area_sqm), 0) a, COALESCE(SUM(image_data != ''), 0) i FROM account_projects WHERE account_id = ?", (user["id"],)).fetchone()
    rating = float(org.get("rating_overall") or 0)
    rank = conn.execute(f"SELECT COUNT(*) + 1 FROM {table} WHERE status = 'approved' AND rating_overall > ?", (rating,)).fetchone()[0]
    total = conn.execute(f"SELECT COUNT(*) FROM {table} WHERE status = 'approved'").fetchone()[0]
    received = [dict(r) for r in conn.execute("SELECT id, author_company, contract_code, score, comment, created_at FROM reviews WHERE target_type = ? AND target_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 10", (ttype, oid))]
    pending_in = conn.execute("SELECT COUNT(*) FROM reviews WHERE target_type = ? AND target_id = ? AND status = 'pending'", (ttype, oid)).fetchone()[0]
    sent = []
    for r in conn.execute("SELECT id, target_type, target_id, contract_code, score, status, created_at FROM reviews WHERE author_company = ? ORDER BY id DESC LIMIT 10", (user["company_name"],)).fetchall():
        d = dict(r)
        t = conn.execute(f"SELECT name FROM {'bureaus' if d['target_type'] == 'bureau' else 'developers'} WHERE id = ?", (d["target_id"],)).fetchone()
        d["target_name"] = t["name"] if t else "—"
        sent.append(d)
    legal = [dict(r) for r in conn.execute("SELECT id, contract_type, summary, status, created_at FROM legal_requests WHERE company_name = ? ORDER BY id DESC LIMIT 10", (user["company_name"],))]
    conn.close()
    checks = [("Город указан", bool(acc["city"])), ("Специализация указана", bool(acc["specialization"])), ("Сайт организации", bool(acc["website_url"])),
              ("Описание от 40 символов", len(acc["description"] or "") >= 40), ("Есть хотя бы один проект", p["c"] > 0), ("Есть проект с фотографией", p["i"] > 0)]
    labels = ([("Сроки", "m_deadlines"), ("Экспертиза", "m_expertise"), ("BIM", "m_bim"), ("Бюджет", "m_budget"), ("Правовая чистота", "m_law")] if architect else
              [("Платёжная дисциплина", "m_payment"), ("Ясность ТЗ", "m_tz_clarity"), ("Авторские права", "m_copyright"), ("Арбитраж", "m_arbitration")])
    return {"rating": rating, "rank": rank, "total": total, "projects": p["c"], "area": p["a"], "since": acc["created_at"],
            "reviews_received": len(received), "pending_in": pending_in, "received": received, "sent": sent, "legal": legal,
            "metrics": [{"label": l, "value": float(org.get(k) or 0)} for l, k in labels],
            "checklist": [{"label": l, "done": d} for l, d in checks], "completeness": round(100 * sum(d for _, d in checks) / len(checks))}

@app.get("/api/accounts/me/projects")
def get_my_projects(user: dict = Depends(require_active_user)):
    conn = get_db()
    rows = [dict(r) for r in conn.execute("SELECT id, title, description, city, area_sqm, stage, year, image_data, created_at FROM account_projects WHERE account_id = ? ORDER BY id DESC", (user["id"],)).fetchall()]
    conn.close()
    return rows

@app.post("/api/accounts/me/projects")
def add_my_project(payload: ProjectCreate, user: dict = Depends(require_active_user)):
    if payload.image_data and not payload.image_data.startswith(("data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,")):
        raise HTTPException(status_code=400, detail="Изображение должно быть JPG, PNG или WebP")
    if payload.image_data:
        try:
            raw = base64.b64decode(payload.image_data.split(",", 1)[1], validate=True)
        except Exception:
            raise HTTPException(status_code=400, detail="Повреждённое изображение")
        if len(raw) > 4 * 1024 * 1024 or not (raw[:3] == b"\xff\xd8\xff" or raw[:8] == b"\x89PNG\r\n\x1a\n" or (raw[:4] == b"RIFF" and raw[8:12] == b"WEBP")):
            raise HTTPException(status_code=400, detail="Файл не является JPG/PNG/WebP размером до 4 МБ")
    conn = get_db()
    cur = conn.cursor()
    cur.execute("INSERT INTO account_projects (account_id, role, title, description, city, area_sqm, stage, year, image_data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (user["id"], user["role"], payload.title.strip(), payload.description.strip(), payload.city.strip(), payload.area_sqm, payload.stage.strip(), payload.year, payload.image_data, datetime.now().isoformat(timespec="seconds")))
    project_id = cur.lastrowid
    table = "bureaus" if user["role"] == "architect" else "developers"
    org = cur.execute(f"SELECT id FROM {table} WHERE account_id=?", (user["id"],)).fetchone()
    if org:
        project_count = cur.execute("SELECT COUNT(*) FROM account_projects WHERE account_id=?", (user["id"],)).fetchone()[0]
        count_column = "projects_done" if user["role"] == "architect" else "completed_objects"
        cur.execute(f"UPDATE {table} SET {count_column}=? WHERE id=?", (project_count, org["id"]))
    conn.commit()
    row = dict(cur.execute("SELECT id, title, description, city, area_sqm, stage, year, image_data, created_at FROM account_projects WHERE id=?", (project_id,)).fetchone())
    conn.close()
    return row

@app.delete("/api/accounts/me/projects/{project_id}")
def delete_my_project(project_id: int, user: dict = Depends(require_active_user)):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("DELETE FROM account_projects WHERE id=? AND account_id=?", (project_id, user["id"]))
    if cur.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Проект не найден")
    table = "bureaus" if user["role"] == "architect" else "developers"
    org = cur.execute(f"SELECT id FROM {table} WHERE account_id=?", (user["id"],)).fetchone()
    if org:
        remaining = [dict(r) for r in cur.execute("SELECT id, title, description, city, area_sqm, stage, year, image_data FROM account_projects WHERE account_id=? ORDER BY id", (user["id"],)).fetchall()]
        count_column = "projects_done" if user["role"] == "architect" else "completed_objects"
        cur.execute(f"UPDATE {table} SET {count_column}=? WHERE id=?", (len(remaining), org["id"]))
    conn.commit()
    conn.close()
    return {"status": "deleted"}

@app.get("/api/health")
def health():
    return {"status": "ok", "service": "STROYKONTUR B2B Backend"}

@app.get("/api/bureaus")
def list_bureaus(city: Optional[str] = None, stage: Optional[str] = None, min_rating: float = 0.0):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT * FROM bureaus WHERE status = 'approved' AND rating_overall >= ? ORDER BY rating_overall DESC", (min_rating,))
    rows = [dict(r) for r in cur.fetchall()]
    result = []
    for r in rows:
        if city and city != "Все" and r["city"] != city:
            continue
        if stage and stage != "Все" and stage not in r["stages"]:
            continue
        r["portfolio"] = json.loads(r["portfolio_json"] or "[]")
        if r.get("account_id"):
            owned = cur.execute("SELECT id, title, description, city, area_sqm, stage, year, image_data FROM account_projects WHERE account_id = ? ORDER BY id DESC", (r["account_id"],)).fetchall()
            for project in owned:
                pr = dict(project)
                r["portfolio"].append({"id": pr["id"], "code": f"СК-{pr['id']:05d}", "title": pr["title"], "area": f"{pr['area_sqm']:g} м²" if pr["area_sqm"] else "Не указана", "stage": pr["stage"] or "Не указан", "year": pr["year"] or "—", "description": pr["description"], "image": pr["image_data"], "city": pr["city"]})
        cur.execute(
            "SELECT * FROM reviews WHERE target_type = 'bureau' AND target_id = ? AND status = 'approved' ORDER BY id DESC",
            (r["id"],)
        )
        r["reviews"] = [dict(rv) for rv in cur.fetchall()]
        result.append(r)
    conn.close()
    return result

@app.get("/api/developers")
def list_developers(city: Optional[str] = None, min_rating: float = 0.0):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT * FROM developers WHERE status = 'approved' AND rating_overall >= ? ORDER BY rating_overall DESC, name COLLATE NOCASE", (min_rating,))
    rows = [dict(r) for r in cur.fetchall()]
    if city and city != "Все":
        rows = [r for r in rows if r.get("city") == city]
    for r in rows:
        try:
            r["portfolio"] = json.loads(r.get("portfolio_json") or "[]")
        except Exception:
            r["portfolio"] = []
        if r.get("account_id"):
            owned = cur.execute("SELECT id, title, description, city, area_sqm, stage, year, image_data FROM account_projects WHERE account_id = ? ORDER BY id DESC", (r["account_id"],)).fetchall()
            r["portfolio"] = [{"id": p["id"], "title": p["title"], "description": p["description"], "city": p["city"], "area": f"{p['area_sqm']:g} м²" if p["area_sqm"] else "Не указана", "stage": p["stage"], "year": p["year"], "image": p["image_data"]} for p in owned]
        cur.execute(
            "SELECT * FROM reviews WHERE target_type = 'developer' AND target_id = ? AND status = 'approved' ORDER BY id DESC",
            (r["id"],)
        )
        r["reviews"] = [dict(rv) for rv in cur.fetchall()]
    conn.close()
    return rows

@app.post("/api/legal/audit")
def create_legal_audit(payload: LegalAuditCreate, user: dict = Depends(require_active_user)):
    contract_type = payload.contract_type.strip()
    summary = payload.summary.strip()
    if len(contract_type) < 2 or len(summary) < 10:
        raise HTTPException(status_code=400, detail="Укажите тип договора и описание вопроса не короче 10 символов")
    conn = get_db()
    cur = conn.cursor()
    today = datetime.now().strftime("%Y-%m-%d")
    cur.execute(
        "INSERT INTO legal_requests (company_name, role, contract_type, summary, created_at, status) VALUES (?, ?, ?, ?, ?, 'pending')",
        (user["company_name"], user["role"], contract_type, summary, today)
    )
    conn.commit()
    new_id = cur.lastrowid
    conn.close()
    return {"id": new_id, "message": "Заявка на правовой аудит зарегистрирована и передана в юридический департамент."}

@app.post("/api/reviews")
def create_review(payload: ReviewCreate, user: dict = Depends(require_active_user)):
    if payload.score < 1.0 or payload.score > 10.0:
        raise HTTPException(status_code=400, detail="Оценка должна быть от 1.0 до 10.0")
    if payload.target_type not in ("bureau", "developer"):
        raise HTTPException(status_code=400, detail="Некорректный объект отзыва")
    expected_role = "developer" if payload.target_type == "bureau" else "architect"
    if user["role"] != expected_role:
        raise HTTPException(status_code=403, detail="Отзыв может оставить участник противоположной стороны договора")
    contract_code = payload.contract_code.strip()[:60]
    comment = payload.comment.strip()[:2000]
    if not contract_code:
        raise HTTPException(status_code=400, detail="Укажите номер договора или АПП")
    if len(comment) < 3:
        raise HTTPException(status_code=400, detail="Добавьте содержательный комментарий")
    _tbl = "bureaus" if payload.target_type == "bureau" else "developers"
    _c = get_db()
    _t = _c.execute(f"SELECT account_id FROM {_tbl} WHERE id = ? AND status = 'approved'", (payload.target_id,)).fetchone()
    _d = _c.execute("SELECT 1 FROM reviews WHERE target_type=? AND target_id=? AND author_company=? AND contract_code=?",
                    (payload.target_type, payload.target_id, user["company_name"], contract_code)).fetchone()
    _c.close()
    if not _t:
        raise HTTPException(status_code=404, detail="Организация не найдена")
    if _t["account_id"] == user["id"]:
        raise HTTPException(status_code=400, detail="Нельзя оставлять отзыв о собственной организации")
    if _d:
        raise HTTPException(status_code=409, detail="Отзыв по этому договору уже отправлен")
    conn = get_db()
    cur = conn.cursor()
    today = datetime.now().strftime("%Y-%m-%d")
    cur.execute("""
    INSERT INTO reviews (
        target_type, target_id, author_company, author_role, contract_code, score, comment, created_at, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    """, (
        payload.target_type, payload.target_id, user["company_name"],
        user["role"], contract_code, payload.score, comment, today
    ))
    conn.commit()
    new_id = cur.lastrowid
    conn.close()
    return {
        "id": new_id,
        "status": "pending",
        "message": "Отзыв отправлен на модерацию. После одобрения он появится в карточке и будет учтён в индексе."
    }

@app.get("/api/admin/pending")
def admin_pending(admin: bool = Depends(require_admin)):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT id, company_name, role, inn, contact_name, email, status, created_at, city, specialization FROM accounts WHERE status = 'pending' ORDER BY id DESC")
    pending_accounts = [dict(r) for r in cur.fetchall()]
    cur.execute("SELECT * FROM developers WHERE status = 'pending' ORDER BY id DESC")
    pending_devs = [dict(r) for r in cur.fetchall()]
    cur.execute("SELECT * FROM reviews WHERE status = 'pending' ORDER BY id DESC")
    pending_reviews = []
    for r in cur.fetchall():
        item = dict(r)
        table = "bureaus" if item["target_type"] == "bureau" else "developers"
        cur.execute(f"SELECT name FROM {table} WHERE id = ?", (item["target_id"],))
        t_row = cur.fetchone()
        item["target_name"] = t_row["name"] if t_row else f"ID #{item['target_id']}"
        pending_reviews.append(item)
    cur.execute("SELECT * FROM legal_requests WHERE status = 'pending' ORDER BY id DESC")
    pending_legal = [dict(r) for r in cur.fetchall()]
    conn.close()
    return {"accounts": pending_accounts, "developers": pending_devs, "reviews": pending_reviews, "legal": pending_legal}

@app.post("/api/admin/accounts/{account_id}/{action}")
def moderate_account(account_id: int, action: str, admin: bool = Depends(require_admin)):
    if action not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="Некорректное действие")
    status = "approved" if action == "approve" else "rejected"
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT * FROM accounts WHERE id = ?", (account_id,))
    account = cur.fetchone()
    if not account:
        conn.close()
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    cur.execute("UPDATE accounts SET status = ? WHERE id = ?", (status, account_id))
    bureau_id = None
    linked_table = "bureaus" if account["role"] == "architect" else "developers"
    if status == "rejected":
        cur.execute(f"UPDATE {linked_table} SET status = 'rejected' WHERE account_id = ?", (account_id,))
    # Одобрение регистрации одновременно создаёт или возвращает в реестр связанную запись.
    if status == "approved" and account["role"] == "architect":
        existing = cur.execute("SELECT id FROM bureaus WHERE account_id = ?", (account_id,)).fetchone()
        if not existing:
            cur.execute("""INSERT INTO bureaus (
                name, city, sro, founded, staff_count, specialization, stages,
                min_budget_mln, rate_per_sqm, rating_overall, m_deadlines,
                m_expertise, m_bim, m_budget, m_law, projects_done,
                active_contracts, description, cover_image, website_url,
                portfolio_json, status, account_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?, '', ?, '[]', 'approved', ?)""",
            (account["company_name"], account["city"] or "Не указан", "Не указано", 0, 0,
             account["specialization"] or "Не указана", "Не указаны",
             account["description"] or "Профиль создан после одобрения регистрации. Данные о проектах и показателях не предоставлены.",
             account["website_url"] or "", account_id))
            bureau_id = cur.lastrowid
        else:
            bureau_id = existing["id"]
            cur.execute("UPDATE bureaus SET status = 'approved' WHERE account_id = ?", (account_id,))
    if status == "approved" and account["role"] == "developer":
        existing_dev = cur.execute("SELECT id FROM developers WHERE account_id = ?", (account_id,)).fetchone()
        if not existing_dev:
            cur.execute("""INSERT INTO developers (
                name, inn, city, segment, volume_sqm, rating_overall, m_payment,
                m_tz_clarity, m_copyright, m_arbitration, completed_objects,
                avg_delay_days, description, status, account_id, website_url, portfolio_json
            ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?, 'approved', ?, ?, '[]')""",
            (account["company_name"], account["inn"], account["city"] or "Не указан", account["specialization"] or "Не указано", account["description"] or "Профиль создан после одобрения регистрации. Показатели появятся после накопления опубликованных отзывов.", account_id, account["website_url"] or ""))
        else:
            cur.execute("UPDATE developers SET status = 'approved' WHERE account_id = ?", (account_id,))
    conn.commit()
    conn.close()
    return {"id": account_id, "status": status, "bureau_id": bureau_id}

@app.post("/api/admin/developers/{dev_id}/{action}")
def moderate_developer(dev_id: int, action: str, admin: bool = Depends(require_admin)):
    if action not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="Некорректное действие")
    status = "approved" if action == "approve" else "rejected"
    conn = get_db()
    cur = conn.cursor()
    cur.execute("UPDATE developers SET status = ? WHERE id = ?", (status, dev_id))
    if cur.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Заявка застройщика не найдена")
    conn.commit()
    conn.close()
    return {"id": dev_id, "status": status}

@app.post("/api/admin/legal/{request_id}/{action}")
def moderate_legal_request(request_id: int, action: str, admin: bool = Depends(require_admin)):
    if action not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="Некорректное действие")
    status = "approved" if action == "approve" else "rejected"
    conn = get_db()
    cur = conn.cursor()
    cur.execute("UPDATE legal_requests SET status = ? WHERE id = ? AND status = 'pending'", (status, request_id))
    if cur.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Обращение не найдено или уже обработано")
    conn.commit()
    conn.close()
    return {"id": request_id, "status": status}

@app.post("/api/admin/reviews/{review_id}/{action}")
def moderate_review(review_id: int, action: str, admin: bool = Depends(require_admin)):
    if action not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="Некорректное действие")
    status = "approved" if action == "approve" else "rejected"
    conn = get_db()
    cur = conn.cursor()
    cur.execute("SELECT target_type, target_id, status FROM reviews WHERE id = ?", (review_id,))
    rev = cur.fetchone()
    if not rev or rev["status"] != "pending":
        conn.close()
        raise HTTPException(status_code=404, detail="Отзыв не найден или уже обработан")
    cur.execute("UPDATE reviews SET status = ? WHERE id = ? AND status = 'pending'", (status, review_id))
    if status == "approved":
        recalculate_target_rating(conn, rev["target_type"], rev["target_id"])
    conn.commit()
    conn.close()
    return {"id": review_id, "status": status}

@app.post("/api/calc/estimate")
def calc_estimate(req: EstimateRequest):
    """Публичный демонстрационный расчёт ПИР. Не требует регистрации."""
    building_types = {
        "residential": ("Жилой комплекс (комфорт / бизнес-класс)", 1.00),
        "highrise": ("Высотный жилой комплекс (100 м и выше)", 1.32),
        "commercial": ("Бизнес-центр / многофункциональный комплекс", 1.18),
        "industrial": ("Промышленный или логистический объект", 0.78),
    }
    if req.building_type not in building_types:
        raise HTTPException(status_code=400, detail="Неизвестный тип объекта")
    stage_weights = {"Концепция": 0.08, "АГР": 0.14, "ПД": 0.34, "РД": 0.36, "BIM": 0.08}
    stages = list(dict.fromkeys(req.stages))
    unknown = [stage for stage in stages if stage not in stage_weights]
    if unknown:
        raise HTTPException(status_code=400, detail="Неизвестная стадия проектирования: " + ", ".join(unknown))
    if not stages:
        raise HTTPException(status_code=400, detail="Выберите хотя бы одну стадию проектирования")
    building_label, multiplier = building_types[req.building_type]
    base_rate = 2350.0
    weight_sum = sum(stage_weights[stage] for stage in stages)
    effective_rate = base_rate * multiplier * weight_sum
    parking_rate = effective_rate * 0.72
    ground_total = req.area_sqm * effective_rate
    parking_total = req.parking_sqm * parking_rate
    total_rub = round(ground_total + parking_total)
    total_mln = round(total_rub / 1_000_000, 2)
    estimated_months = max(4, round(req.area_sqm / 12_000 + len(stages) * 1.4))
    breakdown, allocated = [], 0
    for index, stage in enumerate(stages):
        share = stage_weights[stage] / weight_sum
        amount = total_rub - allocated if index == len(stages) - 1 else round(total_rub * share)
        allocated += amount
        breakdown.append({"stage": stage, "share_percent": round(share * 100, 1),
                          "amount_rub": amount, "amount_mln": round(amount / 1_000_000, 3)})
    return {
        "building_type": req.building_type, "building_label": building_label,
        "area_sqm": req.area_sqm, "parking_sqm": req.parking_sqm, "stages": stages,
        "base_rate_rub_sqm": round(base_rate), "effective_rate_rub_sqm": round(effective_rate),
        "parking_rate_rub_sqm": round(parking_rate), "ground_total_rub": round(ground_total),
        "parking_total_rub": round(parking_total), "total_rub": total_rub,
        "total_mln": total_mln, "estimated_months": estimated_months, "breakdown": breakdown,
        "disclaimer": "Демонстрационная расчётная модель на условной базовой ставке 2 350 ₽/м². Не является сметой, офертой или рыночной статистикой."
    }

FRONTEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend"))
if os.path.exists(FRONTEND_DIR):
    app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")

@app.get("/")
def serve_root():
    index_path = os.path.join(FRONTEND_DIR, "index.html")
    if os.path.exists(index_path):
        return FileResponse(index_path)
    return {"status": "ok", "message": "STROYKONTUR API active"}
