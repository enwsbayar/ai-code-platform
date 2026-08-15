-- ROLLER
CREATE TABLE roles (
  id   SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE
);

-- KULLANICILAR
CREATE TABLE users (
  id               SERIAL PRIMARY KEY,
  email            VARCHAR(255) NOT NULL UNIQUE,
  password_hash    VARCHAR(255) NOT NULL DEFAULT '',
  first_name       VARCHAR(100),
  last_name        VARCHAR(100),
  title            VARCHAR(150),
  department       VARCHAR(150),
  role_id          INTEGER NOT NULL REFERENCES roles(id),
  is_password_set  BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMP NOT NULL DEFAULT NOW()
);

-- ŞİFRE DOĞRULAMA KODLARI (hesap oluşturma / şifremi unuttum)
CREATE TABLE password_reset_codes (
  id         SERIAL PRIMARY KEY,
  email      VARCHAR(255) NOT NULL,
  code       VARCHAR(6) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  used       BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- PROJELER
CREATE TABLE projects (
  id         SERIAL PRIMARY KEY,
  name       VARCHAR(255) NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- PROJE KLASÖRLERI
CREATE TABLE project_folders (
  id          SERIAL PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  folder_name VARCHAR(50)  NOT NULL,
  folder_path VARCHAR(255) NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT NOW()
);

-- ROL DOSYA İZİNLERİ
CREATE TABLE role_file_patterns (
  id          SERIAL PRIMARY KEY,
  role_id     INTEGER NOT NULL REFERENCES roles(id),
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  folder_path VARCHAR(255) NOT NULL,
  can_read    BOOLEAN NOT NULL DEFAULT false,
  can_write   BOOLEAN NOT NULL DEFAULT false
);

-- İZİN TALEPLERİ
CREATE TABLE permission_requests (
  id               SERIAL PRIMARY KEY,
  project_id       INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  requested_by     INTEGER NOT NULL REFERENCES users(id),
  file_path        VARCHAR(255) NOT NULL,
  note             TEXT,
  status           VARCHAR(20) NOT NULL DEFAULT 'pending',
  reviewed_by      INTEGER REFERENCES users(id),
  reviewed_at      TIMESTAMP,
  expires_at       TIMESTAMP,
  created_at       TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Faz 1: kimlik (os_username) + workspace yolu + proje üyeliği + merkezi audit
ALTER TABLE users ADD COLUMN os_username VARCHAR(64) UNIQUE;
ALTER TABLE projects ADD COLUMN workspace_path VARCHAR(512);
ALTER TABLE projects ADD CONSTRAINT projects_name_unique UNIQUE (name);

CREATE TABLE project_members (
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  assigned_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE ai_audit_log (
  id          BIGSERIAL PRIMARY KEY,
  ts          TIMESTAMP NOT NULL DEFAULT NOW(),
  user_id     INTEGER REFERENCES users(id),
  project_id  INTEGER REFERENCES projects(id),
  event_type  VARCHAR(32) NOT NULL,
  tool_name   VARCHAR(64),
  file_path   VARCHAR(512),
  query_text  TEXT,
  result      VARCHAR(16),
  detail      JSONB,
  latency_ms  REAL
);
CREATE INDEX idx_audit_user_ts ON ai_audit_log (user_id, ts DESC);
CREATE INDEX idx_audit_project_ts ON ai_audit_log (project_id, ts DESC);

-- Panel oturumu <-> Cline yazma izni bagi: panelden cikis yapan bir kullanicinin
-- workspace'ine gomulu .auth_token hala gecerli (90 gunluk, panel oturumundan
-- bagimsiz) ama check_permission artik bu bayragi da kontrol ediyor - panel
-- oturumu kapaliyken Cline'in yazma denemeleri reddedilir (bkz. backend/main.py
-- login/logout/check_permission).
ALTER TABLE users ADD COLUMN panel_session_active BOOLEAN NOT NULL DEFAULT false;

-- Referans proje iliskisi: bir proje, ice aktarilip analiz edilmis (RAG'e
-- indexlenmis) baska bir (veya birden fazla) projeyi REFERANS alarak
-- sifirdan olusturulabilir. Salt mantiksal bir bag - fiziksel olarak iki
-- proje workspace/ altinda ayri kardes klasorlerdir. cok-a-cok: bir proje
-- birden fazla referans projeye baglanabilir. ON DELETE CASCADE: referans
-- verilen proje silinirse bu projenin kendisi silinmemeli, sadece o satir
-- (bagin kendisi) kalkar.
CREATE TABLE project_references (
  project_id           INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  reference_project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at           TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, reference_project_id),
  CHECK (project_id <> reference_project_id)
);
