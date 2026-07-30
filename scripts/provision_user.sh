#!/bin/bash
#
# OS hesabi provizyonu (Faz 2.2). Bu makinede (Windows, WSL'de yalnizca docker-desktop
# dagitimi var, genel amacli Linux userspace yok) CALISTIRILAMAZ VE TEST EDILEMEZ -
# gercek Linux dagitimini bekliyor (bkz. faz2.md "Riskler / açık noktalar").
#
# `sync_users.py`'dan os_username'i NULL olan kullanicilar icin OS hesabi acar.
# Gercek kimlik kaynagi (yerel useradd mi, AD/LDAP entegrasyonu mu) UYGULAMA-PLANI.md'nin
# kendi "Açık konular" tablosunda cozulmemis bir karar - bu script yalnizca yerel
# useradd yolunu uyguluyor; AD/LDAP karari verilirse bu script'in govdesi degisir,
# cagrildigi yer (sync_users.py sonrasi) ayni kalir.
#
# Kullanim: sudo ./provision_user.sh <os_username>
#
# workspace/<proje>/FRONTEND ve BACKEND klasorlerine grup bazli erisim (Faz 2.2'nin
# "asil duvar"i) bu script'in disinda, proje olusturuldugunda ayarlanir - bkz.
# assign_project_group() (bu dosyada, ayri fonksiyon).

set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Bu script root/sudo gerektiriyor (useradd, chgrp icin)." >&2
  exit 1
fi

OS_USERNAME="${1:?Kullanim: provision_user.sh <os_username>}"

if id "$OS_USERNAME" &>/dev/null; then
  echo "[provision_user] '$OS_USERNAME' zaten var, atlaniyor."
  exit 0
fi

# NOT: gercek parola/SSH key dagitimi burada YOK - AD/LDAP karari netlesmeden
# guvenli bir varsayilan secilemez (duz metin gecici parola gibi bir workaround
# taslagin kendi ilkeleriyle celisir). Bu, bilincli olarak eksik birakildi.
useradd -m -s /bin/bash "$OS_USERNAME"
echo "[provision_user] OS hesabi olusturuldu: $OS_USERNAME (parola/SSH key AYRI, bkz. AD/LDAP acik konusu)"

# assign_project_group <proje-adi> <frontend|backend|manager>
#
# workspace/<proje>/FRONTEND ve BACKEND klasorlerine role gore grup uyeligi verir.
# Klasorlerin kendisi (setgid + grup sahipligi) proje olusturulurken ayarlanmis olmali
# (bkz. ai-code-platform/database/init.sql -> role_file_patterns, backend/main.py create_project).
assign_project_group() {
  local project_name="$1"
  local role="$2"
  local frontend_group="proj-${project_name}-frontend"
  local backend_group="proj-${project_name}-backend"

  case "$role" in
    frontend)
      usermod -aG "$frontend_group" "$OS_USERNAME"
      ;;
    backend)
      usermod -aG "$backend_group" "$OS_USERNAME"
      ;;
    manager)
      usermod -aG "$frontend_group","$backend_group" "$OS_USERNAME"
      ;;
    *)
      echo "[provision_user] Bilinmeyen rol: $role" >&2
      return 1
      ;;
  esac
  echo "[provision_user] '$OS_USERNAME' -> proje '$project_name' ($role) grup uyeligi eklendi."
}
