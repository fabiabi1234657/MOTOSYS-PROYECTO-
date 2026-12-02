"""Verify part reviews against the running MotoSys HTTPS demo with synthetic data."""
import json
import ssl
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from uuid import uuid4


def main():
    root = Path(__file__).resolve().parents[2]
    tls = ssl.create_default_context(cafile=str(root / "infra/tls/localhost.crt"))
    token = None

    def call(path, method="GET", body=None, key=None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        if key:
            headers["Idempotency-Key"] = key
        request = Request("https://localhost:8443/api/" + path,
                          data=json.dumps(body).encode() if body is not None else None,
                          headers=headers, method=method)
        with urlopen(request, context=tls, timeout=10) as response:
            return response.status, json.load(response)

    tag = uuid4().hex
    credentials = {"email": f"part-test-{tag}@example.invalid", "password": f"PartTest-{tag}"}
    call("core/auth/register", "POST", credentials)
    _, session = call("core/auth/login", "POST", {**credentials, "client": "mobile"})
    token = session["accessToken"]
    _, motorcycle = call("core/motorcycles", "POST", {
        "plate": "PR" + tag[:4].upper(), "make": "Honda", "model": "CB125F",
    })
    vehicle = "core/motorcycles/" + motorcycle["id"]
    now = datetime.now(timezone.utc)
    payload = {"kind": "MAINTENANCE", "category": "preventivo", "description": "Cambio de llanta",
               "amountCop": 1000, "partType": "Llanta", "partPosition": "Delantera",
               "occurredAt": (now - timedelta(days=2)).isoformat(), "reviewKilometers": 100}

    def register(data, key=None):
        return call(vehicle + "/events", "POST", data, key or uuid4().hex)[0]

    key = uuid4().hex
    assert register(payload, key) == 201
    assert register(payload, key) == 200
    assert register({**payload, "partPosition": "Trasera", "reviewKilometers": 200}) == 201
    assert register({**payload, "occurredAt": (now - timedelta(days=1)).isoformat(),
                     "reviewKilometers": 500}) == 201
    assert register({**payload, "partType": "Batería", "partPosition": "General",
                     "reviewDueAt": (now - timedelta(hours=1)).isoformat()}) == 201
    call(vehicle + "/odometer", "PATCH", {"kilometers": 250})
    _, history = call(vehicle + "/events")
    assert len(history) == 4 and all(event["part_label"] for event in history)

    deadline = time.monotonic() + 65
    while time.monotonic() < deadline:
        _, rows = call("notify/notifications")
        reviews = [row for row in rows if row["kind"] == "PART_REVIEW"]
        if len(reviews) >= 2:
            assert len(reviews) == 2, reviews
            assert all(row["plate"] == motorcycle["plate"] for row in reviews)
            assert any("Trasera" in row["message"] and "200 km" in row["message"] for row in reviews)
            assert any("Batería" in row["message"] and "fecha" in row["message"] for row in reviews)
            print("OK: fecha, odómetro, reemplazo por posición, historial y reintento idempotente.")
            return
        time.sleep(3)
    raise AssertionError("El planificador no emitió los dos avisos esperados.")


if __name__ == "__main__":
    main()
