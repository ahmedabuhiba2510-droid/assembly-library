#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
مكتبة تعليمات التجميع - تجهيز الموديلات

بيلف على كل فولدر في models/<القسم>/<الموديل>/ فيه model.json، ويعمل:
  1. model.js جنبه: البيانات + كل الملفات اللي الموديل بيستخدمها (STL / GLB / bin / صور) جوه ملف واحد،
     عشان الموقع يفتح بدبل كليك من غير سيرفر.
  2. data/catalog.js: قايمة كل الموديلات اللي بتظهر في صفحات الأقسام.

التشغيل:  python tools/build.py      (أو دبل كليك على tools/build.bat في ويندوز)
محتاج Python 3 بس، من غير أي مكتبات إضافية.
"""
import base64
import gzip
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.path.join(ROOT, "models")
IMG = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}


def say(msg):
    try:
        print(msg)
    except UnicodeEncodeError:  # Windows console without UTF-8
        print(msg.encode("utf-8", "replace").decode("ascii", "replace"))


def families():
    path = os.path.join(ROOT, "data", "families.js")
    text = open(path, encoding="utf-8").read()
    return [line.split('"')[1] for line in text.splitlines() if 'id: "' in line]


def check(model, folder, fam_ids):
    errs, warns = [], []
    parts = model.get("parts") or {}
    if model.get("family") not in fam_ids:
        errs.append(f'family = "{model.get("family")}" مش من الأقسام: {", ".join(fam_ids)}')
    if not model.get("steps"):
        errs.append("مفيش steps")
    used = set()
    for i, s in enumerate(model.get("steps") or [], 1):
        for a in s.get("add") or []:
            pid = a[0] if isinstance(a, list) else a.get("part")
            if pid not in parts:
                errs.append(f'خطوة {i}: القطعة "{pid}" مش موجودة في parts')
            if pid in used:
                errs.append(f'خطوة {i}: القطعة "{pid}" اتركبت مرتين')
            used.add(pid)
        if s.get("image") and not os.path.isfile(os.path.join(folder, s["image"])):
            errs.append(f'خطوة {i}: الصورة "{s["image"]}" مش موجودة')
    for pid in parts:
        if pid not in used:
            warns.append(f'القطعة "{pid}" مش متركبة في أي خطوة')
    return errs, warns


def needed_files(model):
    files = set()
    for m in model.get("meshes") or []:
        files.add(m["file"])
    for p in (model.get("parts") or {}).values():
        if p.get("file"):
            files.add(p["file"])
    for s in model.get("steps") or []:
        if s.get("image"):
            files.add(s["image"])
    if model.get("thumb"):
        files.add(model["thumb"])
    return sorted(files)


def pack(folder, model):
    out = {}
    for name in needed_files(model):
        path = os.path.join(folder, name)
        if not os.path.isfile(path):
            raise FileNotFoundError(f'الملف "{name}" مش موجود في {folder}')
        raw = open(path, "rb").read()
        ext = os.path.splitext(name)[1].lower()
        if ext in IMG:  # pictures stay as they are
            out[name] = {"b64": base64.b64encode(raw).decode(), "mime": IMG[ext]}
        else:
            out[name] = {"b64": base64.b64encode(gzip.compress(raw, 9)).decode(), "gz": True}
    return out


def main():
    fam_ids = families()
    catalog, bad = [], 0
    for fam in sorted(os.listdir(MODELS)):
        fdir = os.path.join(MODELS, fam)
        if not os.path.isdir(fdir):
            continue
        for mid in sorted(os.listdir(fdir)):
            folder = os.path.join(fdir, mid)
            src = os.path.join(folder, "model.json")
            if not os.path.isfile(src):
                continue
            name = f"{fam}/{mid}"
            try:
                model = json.load(open(src, encoding="utf-8"))
            except ValueError as e:
                say(f"✗ {name}: model.json فيه غلطة في الكتابة: {e}")
                bad += 1
                continue
            model["family"] = model.get("family") or fam
            if model.get("hidden"):
                say(f"- {name}: مستخبي (hidden)، مش هيظهر في المكتبة")
                continue
            if model.get("page"):
                # a finished simulation page that opens as it is (like the Tornado page)
                if not os.path.isfile(os.path.join(folder, model["page"])):
                    say(f'✗ {name}: الصفحة "{model["page"]}" مش موجودة')
                    bad += 1
                    continue
                catalog.append({
                    "id": name, "family": fam, "name": model.get("name") or mid, "code": model.get("code", ""),
                    "brand": model.get("brand", ""), "status": model.get("status", "draft"), "revision": model.get("revision", ""),
                    "updated": model.get("updated", ""), "steps": model.get("stepsCount", 0), "stations": model.get("stationsCount", 0),
                    "page": model["page"],
                })
                say(f"✓ {name}: صفحة جاهزة ({model['page']})")
                continue
            errs, warns = check(model, folder, fam_ids)
            if model["family"] != fam:
                errs.append(f'family في الملف "{model["family"]}" بس الفولدر في {fam}')
            for w in warns:
                say(f"  ! {name}: {w}")
            if errs:
                for e in errs:
                    say(f"✗ {name}: {e}")
                bad += 1
                continue
            try:
                files = pack(folder, model)
            except FileNotFoundError as e:
                say(f"✗ {name}: {e}")
                bad += 1
                continue
            js = "LIB.register(" + json.dumps(model, ensure_ascii=False, separators=(",", ":")) + "," + json.dumps(files, separators=(",", ":")) + ");\n"
            open(os.path.join(folder, "model.js"), "w", encoding="utf-8").write(js)
            stations = {str(s.get("station", i + 1)) for i, s in enumerate(model["steps"])}
            catalog.append({
                "id": name, "family": fam, "name": model.get("name") or mid, "code": model.get("code", ""),
                "brand": model.get("brand", ""), "status": model.get("status", "draft"), "revision": model.get("revision", ""),
                "updated": model.get("updated", ""), "steps": len(model["steps"]), "stations": len(stations),
                "parts": len(model.get("parts") or {}),
            })
            say(f"✓ {name}: {len(model['steps'])} خطوة، {len(model.get('parts') or {})} قطعة، {os.path.getsize(os.path.join(folder, 'model.js')) // 1024} KB")
    with open(os.path.join(ROOT, "data", "catalog.js"), "w", encoding="utf-8") as f:
        f.write("// الملف ده بيتعمل لوحده من tools/build.py. متعدلش فيه بإيدك.\n")
        f.write("LIB.catalog = " + json.dumps(catalog, ensure_ascii=False, indent=1) + ";\n")
    say(f"\nخلص: {len(catalog)} موديل في المكتبة" + (f"، و{bad} فيهم مشاكل اتكتبت فوق" if bad else ""))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
