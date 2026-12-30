#!/usr/bin/env python3
"""Export Supabase Auth users and every Storage bucket to a backup directory."""
import hashlib, json, os, pathlib, sys, time
from urllib.parse import quote
from urllib.request import Request, urlopen
from urllib.error import HTTPError

BASE = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "backup")
ROOT.mkdir(parents=True, exist_ok=True)
HEADERS = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}

def request(url, method="GET", body=None, expect_json=True):
    data = None if body is None else json.dumps(body).encode()
    headers = dict(HEADERS)
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = Request(url, data=data, headers=headers, method=method)
    with urlopen(req, timeout=90) as response:
        raw = response.read()
        content_type = response.headers.get("Content-Type", "")
        if expect_json and "json" in content_type:
            return json.loads(raw.decode())
        return raw

# Export Auth users page-by-page. The containing backup archive is encrypted in CI.
users = []
page = 1
while True:
    batch = request(f"{BASE}/auth/v1/admin/users?page={page}&per_page=500")
    batch = batch.get("users", []) if isinstance(batch, dict) else []
    users.extend(batch)
    if len(batch) < 500:
        break
    page += 1
(ROOT / "auth-users.json").write_text(json.dumps(users, ensure_ascii=False, indent=2))

# Export all buckets and recursively download all objects, including nested folders.
buckets = request(f"{BASE}/storage/v1/bucket")
storage_root = ROOT / "storage"
storage_root.mkdir(exist_ok=True)
manifest = []
for bucket in buckets:
    bucket_id = bucket["id"]
    bucket_dir = storage_root / bucket_id
    bucket_dir.mkdir(parents=True, exist_ok=True)
    def walk(prefix=""):
        offset = 0
        while True:
            items = request(
                f"{BASE}/storage/v1/object/list/{quote(bucket_id, safe='')}",
                method="POST",
                body={"prefix": prefix, "limit": 100, "offset": offset,
                      "sortBy": {"column": "name", "order": "asc"}}
            )
            if not items:
                break
            for item in items:
                name = item["name"]
                rel = f"{prefix}/{name}".strip("/")
                if item.get("id") is None and not item.get("metadata"):
                    walk(rel)
                    continue
                encoded = "/".join(quote(part, safe="") for part in rel.split("/"))
                content = request(
                    f"{BASE}/storage/v1/object/{quote(bucket_id, safe='')}/{encoded}",
                    expect_json=False,
                )
                target = bucket_dir / rel
                resolved_target = target.resolve()
                if not resolved_target.is_relative_to(bucket_dir.resolve()):
                    raise RuntimeError(f"Unsafe Storage object path rejected: {bucket_id}/{rel}")
                resolved_target.parent.mkdir(parents=True, exist_ok=True)
                resolved_target.write_bytes(content)
                manifest.append({"bucket": bucket_id, "path": rel, "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest()})
            if len(items) < 100:
                break
            offset += len(items)
    walk()

(ROOT / "storage-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
summary = {"auth_users": len(users), "storage_buckets": len(buckets),
           "storage_objects": len(manifest), "created_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
(ROOT / "export-summary.json").write_text(json.dumps(summary, indent=2))
print(json.dumps(summary))
