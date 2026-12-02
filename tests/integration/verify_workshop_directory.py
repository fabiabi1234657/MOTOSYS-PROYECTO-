"""Verify the directory against the local Android demo using short-lived synthetic fixtures."""
import hashlib
import json
import secrets
import ssl
import subprocess
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4


def container(service, *args, stdin=None):
    return subprocess.run(
        ["docker", "exec", "-i", f"motosys-android-demo-{service}-1", *args],
        input=stdin, text=True, check=True, capture_output=True,
    ).stdout.strip()


def sql(statement):
    return container("postgres", "psql", "-U", "motosys", "-d", "motosys",
                     "-v", "ON_ERROR_STOP=1", "-tAc", statement)


def main():
    tls = ssl.create_default_context(cafile=str(Path(__file__).resolve().parents[2] / "infra/tls/localhost.crt"))
    tag = uuid4().hex[:10]
    shops = [str(uuid4()) for _ in range(2)]
    users = [str(uuid4()) for _ in range(3)]
    roles = ["SUPER_ADMIN", "WORKSHOP_ADMIN", "RIDER"]
    tokens = [secrets.token_urlsafe(32) for _ in roles]
    keys = ["session:" + hashlib.sha256(token.encode()).hexdigest() for token in tokens]

    def call(path, role, expected=200, method="GET", body=None):
        headers = {"Content-Type": "application/json"}
        if role is not None:
            headers["Authorization"] = "Bearer " + tokens[role]
        request = Request("https://localhost:8443/api/core/" + path, headers=headers, method=method,
                          data=None if body is None else json.dumps(body).encode())
        try:
            with urlopen(request, context=tls, timeout=12) as response:
                assert response.status == expected, (path, response.status, expected)
                return json.load(response)
        except HTTPError as error:
            assert error.code == expected, (path, error.code, expected, error.read().decode())

    def search(filters):
        return call("directory/search", 2, 200, "POST", {"city": f"Prueba {tag}", **filters})["items"]

    def workshop(index, segment):
        return f"workshops/{shops[index]}/{segment}"

    try:
        for index, shop in enumerate(shops):
            sql(f"INSERT INTO workshops (id,name,document_id) VALUES "
                f"('{shop}','Taller ficticio {index} {tag}','PRUEBA-{tag}-{index}')")
        for index, role in enumerate(roles):
            scope = f"'{shops[0]}'" if index == 1 else "NULL"
            sql(f"INSERT INTO users (id,email,role,workshop_id) VALUES "
                f"('{users[index]}','directory-{tag}-{index}@example.invalid','{role}',{scope})")
            payload = {"userId": users[index], "mfa": index != 2, "version": 0,
                       "expiresAt": int(time.time() * 1000) + 900000}
            container("redis", "redis-cli", "-x", "SETEX", keys[index], "900", stdin=json.dumps(payload))

        profile = {"city": f"Prueba {tag}", "neighborhood": "Centro", "address": "Calle de prueba",
                   "phone": "+570000000000", "latitude": 4.61, "longitude": -74.09,
                   "requestedBrand": "Honda", "applicationNote": "Nota privada de prueba"}
        listing = {"sku": "FILTRO-1", "name": "Filtro de aceite", "manufacturer": "Fabricante ficticio",
                   "origin": "COMPATIBLE", "availability": "IN_STOCK", "warranty": "30 días",
                   "compatibility": "Honda | CB125F | 2024; Honda | CB125F | 2025"}
        call("directory/search", None, 401, "POST", {})
        call(workshop(1, "directory"), 1, 403, "PATCH", profile)
        call(workshop(0, "inventory"), 2, 403, "PATCH", listing)
        call("admin/directory", 2, 403)
        assert call(workshop(0, "directory"), 1, 200, "PATCH", profile)["status"] == "PENDING"
        call(workshop(0, "inventory"), 1, 200, "PATCH", listing)
        call(workshop(1, "directory"), 0, 200, "PATCH", {**profile, "latitude": 4.8})
        call(workshop(1, "inventory"), 0, 200, "PATCH", listing)
        assert not search({})
        call(f"admin/directory/{shops[0]}", 1, 403, "PATCH", {"decision": "APPROVE"})
        call(f"admin/directory/{shops[0]}", 0, 400, "PATCH", {"decision": "APPROVE", "brand": "Honda"})
        call(f"admin/directory/{shops[0]}", 0, 200, "PATCH",
             {"decision": "APPROVE", "brand": "Honda", "evidence": "Acreditación simulada para esta prueba"})
        call(f"admin/directory/{shops[1]}", 0, 200, "PATCH", {"decision": "APPROVE"})
        rows = search({"part": "filtro", "make": "Honda", "model": "CB125F", "year": 2025,
                       "latitude": 4.6, "longitude": -74.09})
        assert [row["workshopId"] for row in rows] == shops
        assert rows[0]["distanceKm"] < rows[1]["distanceKm"]
        assert [row["verifiedBrand"] for row in rows] == ["Honda", None]
        assert "applicationNote" not in rows[0]["profile"] and "evidence" not in rows[0]
        assert not search({"year": 2023})
        assert len(search({"kind": "INDEPENDENT"})) == 1
        call(workshop(0, "stock"), 1, 200, "PATCH", {"sku": "FILTRO-1", "availability": "ON_ORDER"})
        assert search({"kind": "AUTHORIZED"})[0]["listing"]["availability"] == "ON_ORDER"
        assert call(workshop(0, "directory"), 1, 200, "PATCH",
                    {**profile, "address": "Otra dirección de prueba"})["status"] == "PENDING"
        assert not search({"kind": "AUTHORIZED"})
        call(f"admin/directory/{shops[1]}", 0, 200, "PATCH", {"decision": "UNPUBLISH"})
        assert not search({})
        print("OK: roles, publicación, acreditación, compatibilidad, cercanía, stock y datos privados.")
    finally:
        container("redis", "redis-cli", "DEL", *keys)
        predicates = ",".join(f"'{item}'" for item in users)
        choices = ",".join(f"'{item}'" for item in shops)
        sql(f"DELETE FROM workshop_products WHERE workshop_id IN ({choices}); "
            f"DELETE FROM users WHERE id IN ({predicates}); DELETE FROM workshops WHERE id IN ({choices});")


if __name__ == "__main__":
    main()
