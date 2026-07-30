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
