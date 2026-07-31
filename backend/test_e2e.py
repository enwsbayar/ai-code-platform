import requests
import json
import os

BASE_URL = "http://localhost:8000"

def run_tests():
    print("==================================================")
    print("🚀 AI CODE PLATFORM - UÇTAN UCA (E2E) TEST SUITE")
    print("==================================================\n")

    # ----------------------------------------------------
    # TEST 1: Health Check
    # ----------------------------------------------------
    print("[TEST 1] Health Check Testi...")
    res = requests.get(f"{BASE_URL}/health")
    assert res.status_code == 200, f"Health check failed: {res.text}"
    print(f"  --> ✅ PASSED | Response: {res.json()}\n")

    # ----------------------------------------------------
    # TEST 2: Auth Login (Manager & Developer)
    # ----------------------------------------------------
    print("[TEST 2] Auth (Login) Testi...")
    
    # Manager Login
    login_mgr = requests.post(f"{BASE_URL}/auth/login", json={
        "username": "john.smith@company.com",
        "password": "Pass123!"
    })
    assert login_mgr.status_code == 200, f"Manager login failed: {login_mgr.text}"
    mgr_data = login_mgr.json()
    mgr_token = mgr_data["access_token"]
    print(f"  --> ✅ Manager Login (John Smith) PASSED | Role: {mgr_data['role_name']}")

    # Dev Login
    login_dev = requests.post(f"{BASE_URL}/auth/login", json={
        "username": "user03@example.com",
        "password": "Pass123!"
    })
    assert login_dev.status_code == 200, f"Dev login failed: {login_dev.text}"
    dev_data = login_dev.json()
    dev_token = dev_data["access_token"]
    print(f"  --> ✅ Developer Login (user03) PASSED | Role: {dev_data['role_name']}\n")

    mgr_headers = {"Authorization": f"Bearer {mgr_token}"}
    dev_headers = {"Authorization": f"Bearer {dev_token}"}

    # ----------------------------------------------------
    # TEST 3: Create & List Projects
    # ----------------------------------------------------
    print("[TEST 3] Proje Oluşturma ve Listeleme Testi...")
    project_name = "ERP_Test_Project"
    
    # Create project as manager
    create_res = requests.post(
        f"{BASE_URL}/projects",
        json={"name": project_name},
        headers=mgr_headers
    )
    if create_res.status_code == 200:
        project = create_res.json()
        print(f"  --> ✅ Proje Oluşturuldu: {project['name']} (ID: {project['id']})")
        print(f"      Workspace Path: {project['workspace_path']}")
    else:
        print(f"  --> ℹ️ Proje zaten mevcut olabilir: {create_res.status_code} | {create_res.text}")

    # List projects as Manager
    list_mgr = requests.get(f"{BASE_URL}/projects", headers=mgr_headers)
    assert list_mgr.status_code == 200, f"List projects failed: {list_mgr.text}"
    mgr_projects = list_mgr.json()
    target_project = next((p for p in mgr_projects if p["name"] == project_name), mgr_projects[0])
    project_id = target_project["id"]
    print(f"  --> ✅ Manager Proje Listesi ({len(mgr_projects)} adet proje bulundu). Target ID: {project_id}")

    # Add dev to project members
    add_mem = requests.post(
        f"{BASE_URL}/projects/{project_id}/members",
        json={"user_id": int(dev_data["role_id"])}, # dev user ID from token sub if available
        headers=mgr_headers
    )
    print(f"  --> ✅ Developer Projeye Eklendi: {add_mem.json()}\n")

    # ----------------------------------------------------
    # TEST 4: Launch Project (VS Code Remote-SSH & Provisioning)
    # ----------------------------------------------------
    print("[TEST 4] Proje Başlatma (Launch & Workspace Provisioning) Testi...")
    launch_res = requests.get(
        f"{BASE_URL}/projects/{project_id}/launch",
        headers=mgr_headers
    )
    assert launch_res.status_code == 200, f"Launch failed: {launch_res.text}"
    launch_info = launch_res.json()
    print(f"  --> ✅ Launch URI Oluşturuldu: {launch_info['vscode_uri']}")
    print(f"      SSH Target: {launch_info['ssh_user']}@{launch_info['ssh_host']}")
    print(f"      Remote Path: {launch_info['remote_path']}\n")

    # ----------------------------------------------------
    # TEST 5: Internal Permission Check & Audit Log
    # ----------------------------------------------------
    print("[TEST 5] İzin Kontrolü ve Audit Log Testi...")
    
    # Check permission for os_username BAYO
    perm_res = requests.post(
        f"{BASE_URL}/internal/permissions/check",
        json={
            "os_username": "BAYO",
            "project_name": project_name,
            "file_path": "FRONTEND/src/App.tsx",
            "mode": "write"
        },
        headers=mgr_headers
    )
    assert perm_res.status_code == 200
    print(f"  --> ✅ BAYO / FRONTEND İzin Kontrolü: Allowed={perm_res.json().get('allowed')}")

    # Record Audit Event
    audit_event = requests.post(
        f"{BASE_URL}/internal/audit",
        json={
            "project_id": project_id,
            "event_type": "file_write",
            "tool_name": "editor",
            "file_path": "FRONTEND/src/App.tsx",
            "result": "ok",
            "latency_ms": 45.2
        },
        headers=mgr_headers
    )
    assert audit_event.status_code == 200
    print(f"  --> ✅ Audit Kaydı Ekledi: ID={audit_event.json().get('id')}")

    # Query Audit Log
    audit_logs = requests.get(f"{BASE_URL}/audit?limit=5", headers=mgr_headers)
    assert audit_logs.status_code == 200
    print(f"  --> ✅ Manager Audit Logları Çekildi ({len(audit_logs.json())} kayit gösteriliyor)\n")

    # ----------------------------------------------------
    # TEST 6: RAG Status Check
    # ----------------------------------------------------
    print("[TEST 6] RAG Status Check Testi...")
    rag_res = requests.get(f"{BASE_URL}/rag/status", headers=mgr_headers)
    assert rag_res.status_code == 200, f"RAG status failed: {rag_res.text}"
    rag_info = rag_res.json()
    print(f"  --> ✅ RAG Status Başarılı | Qdrant Koleksiyon Durumları:")
    for col in rag_info.get("collections", []):
        print(f"      • {col['source_type']}: {col['chunk_count']} chunk")
    
    print("\n==================================================")
    print("🎉 TÜM UÇTAN UCA TESTLER BAŞARIYLA GEÇTİ!")
    print("==================================================")

if __name__ == "__main__":
    run_tests()
