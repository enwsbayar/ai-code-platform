FROM python:3.11-slim

WORKDIR /app

# git: provisioning.py projeleri kendi git repo'su yapmak icin kullanir
# (bkz. provisioning.py _ensure_project_git_repo - workspace/ platformun
# kendi git deposunun icinde oldugu icin, proje kendi .git'i olmadan
# `git log`/`show` yukari tirmanip platformun tum gecmisini donduruyordu).
RUN apt-get update && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
