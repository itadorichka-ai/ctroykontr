import sqlite3
import json
import os

DB_PATH = os.getenv("STROYKONTUR_DB_PATH") or os.path.join(os.path.dirname(__file__), "stroykontur.db")

def get_db():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    cur = conn.cursor()

    cur.execute("""
    CREATE TABLE IF NOT EXISTS bureaus (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        city TEXT NOT NULL,
        sro TEXT NOT NULL,
        founded INTEGER NOT NULL,
        staff_count INTEGER NOT NULL,
        specialization TEXT NOT NULL,
        stages TEXT NOT NULL,
        min_budget_mln REAL NOT NULL,
        rate_per_sqm INTEGER NOT NULL,
        rating_overall REAL NOT NULL,
        m_deadlines REAL NOT NULL,
        m_expertise REAL NOT NULL,
        m_bim REAL NOT NULL,
        m_budget REAL NOT NULL,
        m_law REAL NOT NULL,
        projects_done INTEGER NOT NULL,
        active_contracts INTEGER NOT NULL,
        description TEXT NOT NULL,
        cover_image TEXT DEFAULT '',
        website_url TEXT DEFAULT '',
        portfolio_json TEXT NOT NULL,
        status TEXT DEFAULT 'approved',
        account_id INTEGER UNIQUE
    )
    """)

    cur.execute("PRAGMA table_info(bureaus)")
    cols = [r[1] for r in cur.fetchall()]
    if "cover_image" not in cols:
        cur.execute("ALTER TABLE bureaus ADD COLUMN cover_image TEXT DEFAULT ''")
    if "website_url" not in cols:
        cur.execute("ALTER TABLE bureaus ADD COLUMN website_url TEXT DEFAULT ''")
    if "account_id" not in cols:
        cur.execute("ALTER TABLE bureaus ADD COLUMN account_id INTEGER")

    cur.execute("""
    CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role TEXT NOT NULL CHECK(role IN ('architect','developer')),
        company_name TEXT NOT NULL,
        inn TEXT NOT NULL,
        contact_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        city TEXT DEFAULT '',
        specialization TEXT DEFAULT '',
        website_url TEXT DEFAULT '',
        description TEXT DEFAULT ''
    )
    """)

    # Account-linked developer profiles and portfolio projects are created after the developer table.

    cur.execute("PRAGMA table_info(accounts)")
    account_cols = [r[1] for r in cur.fetchall()]
    for col, definition in [("city", "TEXT DEFAULT ''"), ("specialization", "TEXT DEFAULT ''"), ("website_url", "TEXT DEFAULT ''"), ("description", "TEXT DEFAULT ''")]:
        if col not in account_cols:
            cur.execute(f"ALTER TABLE accounts ADD COLUMN {col} {definition}")

    cur.execute("""
    CREATE TABLE IF NOT EXISTS developers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        inn TEXT NOT NULL,
        city TEXT NOT NULL,
        segment TEXT NOT NULL,
        volume_sqm INTEGER NOT NULL,
        rating_overall REAL NOT NULL,
        m_payment REAL NOT NULL,
        m_tz_clarity REAL NOT NULL,
        m_copyright REAL NOT NULL,
        m_arbitration REAL NOT NULL,
        completed_objects INTEGER NOT NULL,
        avg_delay_days INTEGER NOT NULL,
        description TEXT NOT NULL,
        status TEXT DEFAULT 'approved'
    )
    """)

    # Account-linked developer profiles and portfolio projects.
    cur.execute("PRAGMA table_info(developers)")
    developer_cols = [r[1] for r in cur.fetchall()]
    if "account_id" not in developer_cols:
        cur.execute("ALTER TABLE developers ADD COLUMN account_id INTEGER")
    if "website_url" not in developer_cols:
        cur.execute("ALTER TABLE developers ADD COLUMN website_url TEXT DEFAULT ''")
    if "portfolio_json" not in developer_cols:
        cur.execute("ALTER TABLE developers ADD COLUMN portfolio_json TEXT DEFAULT '[]'")

    cur.execute("""
    CREATE TABLE IF NOT EXISTS account_projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('architect','developer')),
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        city TEXT DEFAULT '',
        area_sqm REAL DEFAULT 0,
        stage TEXT DEFAULT '',
        year INTEGER DEFAULT 0,
        image_data TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY(account_id) REFERENCES accounts(id)
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        target_type TEXT NOT NULL,
        target_id INTEGER NOT NULL,
        author_company TEXT NOT NULL,
        author_role TEXT NOT NULL,
        contract_code TEXT NOT NULL,
        score REAL NOT NULL,
        comment TEXT NOT NULL,
        created_at TEXT NOT NULL,
        status TEXT DEFAULT 'pending'
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS legal_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_name TEXT NOT NULL,
        role TEXT NOT NULL,
        contract_type TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        status TEXT DEFAULT 'pending'
    )
    """)

    cur.execute("SELECT COUNT(*) FROM bureaus")
    if cur.fetchone()[0] == 0:
        seed_bureaus = [
            (
                "АБ «Модуль-Проект»", "Москва", "СРО-П-045-11022014", 2014, 74,
                "Жилые комплексы бизнес- и комфорт-класса", "АГР, ПД, РД, BIM",
                18.0, 2400, 94.8, 96.0, 98.0, 95.0, 92.0, 93.0, 42, 4,
                "Специализация на монолитно-каркасном домостроении, прохождении Мосгосэкспертизы с первого захода и сквозном BIM-моделировании LOD 400.",
                "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1000&q=80",
                json.dumps([
                    {"code": "ПР-2025/01", "title": "ЖК «Квартал Набережный»", "area": "84 000 м²", "stage": "ПД + РД + Авторский надзор", "expertise": "Положительное заключение МГЭ", "year": 2025, "image": "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80"},
                    {"code": "ПР-2024/14", "title": "МФК «Северный Контур»", "area": "52 500 м²", "stage": "АГР + ПД (BIM)", "expertise": "Свидетельство АГР получено", "year": 2024, "image": "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=900&q=80"}
                ], ensure_ascii=False),
                "approved"
            ),
            (
                "Проектный институт «ГрадИнжиниринг»", "Санкт-Петербург", "СРО-П-112-08092011", 2011, 118,
                "Крупнопанельное и сборно-монолитное жильё, КОТ", "ПД, РД, Генплан, Инженерные сети",
                25.0, 2100, 92.4, 94.0, 95.0, 89.0, 93.0, 91.0, 68, 6,
                "Комплексное проектирование территорий комплексного освоения (КОТ), внутриплощадочных магистральных сетей и социальных объектов.",
                "https://images.unsplash.com/photo-1515263487990-61b07816b324?auto=format&fit=crop&w=1000&q=80",
                json.dumps([
                    {"code": "ПР-2025/08", "title": "ЖР «Балтийская Дуга»", "area": "140 000 м²", "stage": "ППТ + ПД + РД", "expertise": "Госэкспертиза СПб", "year": 2025, "image": "https://images.unsplash.com/photo-1515263487990-61b07816b324?auto=format&fit=crop&w=900&q=80"},
                    {"code": "ПР-2024/19", "title": "Школа на 1125 мест, Приморский р-н", "area": "21 400 м²", "stage": "ПД + РД", "expertise": "Положительное заключение", "year": 2024, "image": "https://images.unsplash.com/photo-1562774053-701939374585?auto=format&fit=crop&w=900&q=80"}
                ], ensure_ascii=False),
                "approved"
            ),
            (
                "Студия «АрхТектоника»", "Екатеринбург", "СРО-П-088-19042016", 2016, 48,
                "Общественные здания, бизнес-центры, редевелопмент", "Концепция, АГР, ПД, BIM",
                12.0, 2650, 91.2, 89.0, 93.0, 96.0, 88.0, 90.0, 31, 3,
                "Архитектурные концепции высокой сложности, фасадные системы НВФ/СПК, информационное моделирование в Revit и Renga.",
                "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1000&q=80",
                json.dumps([
                    {"code": "ПР-2025/03", "title": "БЦ «Исеть-Тауэр Блок Б»", "area": "46 000 м²", "stage": "АГР + ПД", "expertise": "Негосударственная экспертиза", "year": 2025, "image": "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=900&q=80"},
                    {"code": "ПР-2023/22", "title": "Реконструкция цеха под технопарк", "area": "28 000 м²", "stage": "ПД + РД", "expertise": "Введён в эксплуатацию", "year": 2023, "image": "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=900&q=80"}
                ], ensure_ascii=False),
                "approved"
            ),
            (
                "Бюро «Синтез-Форм»", "Казань", "СРО-П-164-03112017", 2017, 39,
                "Жилая застройка комфорт-класса и социальная инфраструктура", "АГР, ПД, РД",
                10.0, 1950, 88.6, 90.0, 91.0, 84.0, 91.0, 87.0, 29, 3,
                "Оптимизация продаваемых площадей (выход полезной площади до 78.4%), плотное сопровождение в региональной экспертизе.",
                "https://images.unsplash.com/photo-1574362848149-11496d93a7c7?auto=format&fit=crop&w=1000&q=80",
                json.dumps([
                    {"code": "ПР-2024/11", "title": "ЖК «Зелёный Берег»", "area": "63 000 м²", "stage": "ПД + РД", "expertise": "ГАУ УГЭЦ РТ", "year": 2024, "image": "https://images.unsplash.com/photo-1574362848149-11496d93a7c7?auto=format&fit=crop&w=900&q=80"},
                    {"code": "ПР-2023/09", "title": "Общественный центр «Казань-Арт»", "area": "18 200 м²", "stage": "АГР + ПД", "expertise": "Положительное заключение", "year": 2023, "image": "https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=900&q=80"}
                ], ensure_ascii=False),
                "approved"
            ),
            (
                "АМ «Вертикаль-Проект»", "Москва", "СРО-П-019-22062012", 2012, 92,
                "Высотные жилые комплексы (100м+) и многоуровневые стилобаты", "АГР, ПД, РД, СТУ, BIM",
                35.0, 3100, 96.1, 97.0, 97.0, 98.0, 94.0, 95.0, 54, 5,
                "Проектирование уникальных и высотных объектов, разработка и защита СТУ по пожарной безопасности и конструктивным решениям.",
                "https://images.unsplash.com/photo-1479839672679-a46483c0e7c8?auto=format&fit=crop&w=1000&q=80",
                json.dumps([
                    {"code": "ПР-2025/12", "title": "ЖК «Триумф-Парк Высота»", "area": "112 000 м²", "stage": "АГР + ПД + РД", "expertise": "ФАУ Главгосэкспертиза", "year": 2025, "image": "https://images.unsplash.com/photo-1479839672679-a46483c0e7c8?auto=format&fit=crop&w=900&q=80"},
                    {"code": "ПР-2024/02", "title": "Башня «Сити-Горизонт» (165 м)", "area": "76 400 м²", "stage": "СТУ + ПД + BIM", "expertise": "ФАУ Главгосэкспертиза", "year": 2024, "image": "https://images.unsplash.com/photo-1503387762-592deb58ef4e?auto=format&fit=crop&w=900&q=80"}
                ], ensure_ascii=False),
                "approved"
            ),
            (
                "ООО «ПромГражданСтройПроект»", "Новосибирск", "СРО-П-131-14022015", 2015, 61,
                "Логистические хабы, индустриальные парки, жильё", "ПД, РД, Генплан",
                14.0, 1800, 87.4, 91.0, 89.0, 82.0, 90.0, 85.0, 47, 4,
                "Рациональные конструктивные схемы каркасов, оптимизация металлоёмкости и бетоноёмкости до 14% без потери несущей способности.",
                "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=1000&q=80",
                json.dumps([
                    {"code": "ПР-2024/05", "title": "Логистический комплекс «Обь-Терминал»", "area": "75 000 м²", "stage": "ПД + РД", "expertise": "Положительное заключение", "year": 2024, "image": "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=900&q=80"}
                ], ensure_ascii=False),
                "approved"
            ),
            (
                "АПБ «Контур-Юг»", "Краснодар", "СРО-П-178-09032018", 2018, 34,
                "Курортная недвижимость, апарт-отели, жилые кварталы", "Концепция, АГР, ПД, РД",
                11.0, 2050, 89.5, 88.0, 90.0, 87.0, 92.0, 90.0, 24, 3,
                "Учёт сейсмичности 8–9 баллов в конструктивных разделах КР, прохождение краевой экспертизы.",
                "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1000&q=80",
                json.dumps([
                    {"code": "ПР-2025/04", "title": "Апарт-комплекс «Морской Бриз»", "area": "38 500 м²", "stage": "АГР + ПД + РД", "expertise": "Краевая госэкспертиза", "year": 2025, "image": "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=900&q=80"}
                ], ensure_ascii=False),
                "approved"
            ),
            (
                "НИИ «СтройИнжиниринг-Север»", "Санкт-Петербург", "СРО-П-033-17082010", 2010, 130,
                "Реконструкция исторического фонда, сложные фундаменты, нулевой цикл", "ПД, РД, Обследование, BIM",
                22.0, 2750, 93.7, 95.0, 96.0, 91.0, 92.0, 94.0, 81, 5,
                "Геотехническое обоснование, проектирование ограждений котлованов «стена в грунте» в условиях плотной городской застройки.",
                "https://images.unsplash.com/photo-1513584684374-8bab748fbf90?auto=format&fit=crop&w=1000&q=80",
                json.dumps([
                    {"code": "ПР-2024/17", "title": "МФК на Петроградской стороне", "area": "49 000 м²", "stage": "ПД + РД + Геотехника", "expertise": "КГИОП + Госэкспертиза", "year": 2024, "image": "https://images.unsplash.com/photo-1513584684374-8bab748fbf90?auto=format&fit=crop&w=900&q=80"}
                ], ensure_ascii=False),
                "approved"
            )
        ]
        cur.executemany("""
        INSERT INTO bureaus (
            name, city, sro, founded, staff_count, specialization, stages, min_budget_mln, rate_per_sqm,
            rating_overall, m_deadlines, m_expertise, m_bim, m_budget, m_law,
            projects_done, active_contracts, description, cover_image, portfolio_json, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, seed_bureaus)

    cur.execute("SELECT COUNT(*) FROM developers")
    if cur.fetchone()[0] == 0:
        seed_devs = [
            (
                "ГК «Основа-Девелопмент»", "7704819204", "Москва", "Бизнес и комфорт-класс",
                640000, 93.5, 96.0, 91.0, 94.0, 93.0, 19, 2,
                "Соблюдает график авансирования этапов ПД/РД в течение 5 банковских дней после подписания АПП. Полный комплект ИРД до старта работ.",
                "approved"
            ),
            (
                "Строительный холдинг «Северная Корона»", "7810492811", "Санкт-Петербург", "Комплексное освоение территорий (КОТ)",
                920000, 89.2, 88.0, 86.0, 92.0, 91.0, 27, 6,
                "Крупный заказчик с большим объёмом РД. Корректировки квартирографии на стадии ПД оформляются через официальные допсоглашения.",
                "approved"
            ),
            (
                "Девелоперская группа «УралСтройИнвест»", "6671092834", "Екатеринбург", "Жилая и коммерческая недвижимость",
                410000, 91.8, 94.0, 90.0, 91.0, 92.0, 14, 3,
                "Прозрачная приёмка документации через среду общих данных (BIM360 / Pilot-ICE), корректное закрепление авторского надзора.",
                "approved"
            ),
            (
                "ООО «СпецЗастройщик Вектор-Юг»", "2310294810", "Краснодар", "Комфорт-класс",
                230000, 76.4, 72.0, 74.0, 81.0, 79.0, 8, 19,
                "Зафиксированы задержки финального расчёта по закрывающим актам до 19 рабочих дней и частые изменения ТЗ после прохождения АГР.",
                "approved"
            ),
            (
                "АО «СЗ Горизонт-Капитал»", "7725901122", "Москва", "Премиум и бизнес-класс",
                310000, 85.0, 87.0, 83.0, 85.0, 85.0, 5, 5,
                "Заявка на аккредитацию: приложена выписка ЕГРЮЛ, разрешение на строительство и проектная декларация ЖК «Горизонт».",
                "pending"
            )
        ]
        cur.executemany("""
        INSERT INTO developers (
            name, inn, city, segment, volume_sqm, rating_overall,
            m_payment, m_tz_clarity, m_copyright, m_arbitration,
            completed_objects, avg_delay_days, description, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, seed_devs)

    cur.execute("SELECT COUNT(*) FROM reviews")
    if cur.fetchone()[0] == 0:
        seed_reviews = [
            (
                "bureau", 1, "ГК «Основа-Девелопмент»", "Застройщик", "ДГ-2025/041", 9.6,
                "Раздел ПД по корпусам 1–3 прошёл негосударственную экспертизу без замечаний по конструктиву. BIM-модель передана в срок по АПП №4.",
                "2026-10-14", "approved"
            ),
            (
                "bureau", 2, "СХ «Северная Корона»", "Застройщик", "ДГ-2025/118", 9.2,
                "Сильный инженерный блок по наружным сетям. Небольшой сдвиг по разделу ТХ на 4 дня был оперативно закрыт до загрузки в экспертизу.",
                "2026-11-02", "approved"
            ),
            (
                "bureau", 5, "ГК «Основа-Девелопмент»", "Застройщик", "ДГ-2025/077", 9.8,
                "Высокий уровень проработки СТУ и конструктивной схемы высотной части. Все коллизии в Navisworks устранены до выдачи РД в производство работ.",
                "2026-11-18", "approved"
            ),
            (
                "developer", 1, "АБ «Модуль-Проект»", "Архитектурное бюро", "ДГ-2025/041", 9.5,
                "Оплата этапов строго по календарному плану, ИРД и ГПЗУ предоставлены в полном объёме до подписания договора.",
                "2026-10-18", "approved"
            ),
            (
                "bureau", 1, "ДГ «УралСтройИнвест»", "Застройщик", "ДГ-2026/009", 9.4,
                "Выполнили расчёт инсоляции, КЕО и разработали буклет АГР для многофункционального комплекса в установленный договором срок.",
                "2026-12-01", "pending"
            )
        ]
        cur.executemany("""
        INSERT INTO reviews (
            target_type, target_id, author_company, author_role, contract_code, score, comment, created_at, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, seed_reviews)

    conn.commit()
    conn.close()
