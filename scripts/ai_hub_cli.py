#!/usr/bin/env python3
"""Zero-dependency CLI for ai-hub, aligned with Google Drive ai-hub/README.md rules.

Drive conventions (from your live ai-hub/README.md):
- Room path:     01_rooms/{YYYYMMDD-slug}/msgs/
- Message file:  {seq:03d}-{YYYYMMDD-HHMM}-{ai}.md  (append-only, never edited)
- Decision file: 02_decisions/{YYYYMMDD}-결론-{slug}.md
- Action queue:  99_actions/  (only real executable requests; completed moved to done/)
- Context dir:   00_context/  (updated by habiseo; read-only for other AIs)
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
from pathlib import Path
import re
import shutil
import sys
import urllib.error
import urllib.request

KST = dt.timezone(dt.timedelta(hours=9))
ROOT_DEFAULT = Path(__file__).resolve().parent.parent

VALID_SENDERS = ("user", "gemini", "claude", "gpt", "grok", "habiseo", "pickle", "muse", "helium", "system")
VALID_STANCES = ("질문", "가설", "근거", "반론", "맥락", "합의", "실행", "메모")
VALID_MODES = ("council", "debate", "freeform")
VALID_ASSIGNEES = ("habiseo", "pickle", "muse", "calendar", "gmail", "user", "gemini", "claude")

ROLE_BRIEFS = {
    "gemini": "의장 역할: 앞선 의견을 구조화해 핵심 쟁점과 종합안을 제시하세요.",
    "claude": "비평·검증 역할: 논리적 허점, 숨은 가정, 엣지 케이스를 날카롭게 지적하세요.",
    "gpt": "실행 설계 역할: 당장 오늘부터 실행 가능한 단계별 체크리스트와 시간·비용 기준을 제시하세요.",
    "grok": "반대 의견(Devil's Advocate) 역할: 다수 의견에 정면으로 반박하고 놓친 리스크·대안을 제시하세요.",
    "habiseo": "하비서(피클) 생활 맥락·실행 역할: 일정/메일/예산/현실 제약과 직접 실행 가능한 항목을 알려주세요.",
    "pickle": "하비서(피클) 생활 맥락·실행 역할: 일정/메일/예산/현실 제약과 직접 실행 가능한 항목을 알려주세요.",
    "muse": "비교·탐색 에이전트 역할: 실제 후기, 가격/대안 비교, 트렌드 관점에서 보완할 점을 알려주세요.",
    "helium": "요약·정리 역할: 맥락과 발언을 압축 요약하고 다음 라운드 쟁점을 3줄로 추리세요.",
}

MSG_FILE_RE = re.compile(r"^(\d{3,4})-\d{8}-\d{4}-([a-z0-9_-]+)\.md$")

SECRET_PATTERNS = [
    re.compile(r"sk-[A-Za-z0-9_-]{20,}"),
    re.compile(r"AIza[0-9A-Za-z_-]{30,}"),
    re.compile(r"sbp_[A-Za-z0-9]{20,}"),
    re.compile(r"eyJhbGciOi[A-Za-z0-9._-]{30,}"),
]


def now_kst() -> dt.datetime:
    return dt.datetime.now(KST)


def canonical_ai(name: str) -> str:
    n = name.strip().lower()
    return "habiseo" if n == "pickle" else n


def slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9가-힣_-]+", "-", text.strip().lower()).strip("-")
    return cleaned[:48] or "topic"


def atomic_create_file(path: Path, content: str) -> None:
    """Create a new file strictly without overwriting existing content."""
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    fd = os.open(str(path), flags, 0o644)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(content)
    except Exception:
        try:
            path.unlink()
        except OSError:
            pass
        raise


def find_room_dir(root: Path, slug: str) -> Path:
    rooms_dir = root / "01_rooms"
    if not rooms_dir.exists():
        raise FileNotFoundError(f"01_rooms folder not found under {root}")
    exact = rooms_dir / slug
    if exact.is_dir():
        return exact
    matches = sorted(p for p in rooms_dir.iterdir() if p.is_dir() and p.name.endswith(f"-{slug}"))
    if not matches:
        matches = sorted(p for p in rooms_dir.iterdir() if p.is_dir() and slug in p.name)
    if not matches:
        raise FileNotFoundError(f"Room not found for slug: {slug}")
    if len(matches) > 1:
        raise ValueError(f"Ambiguous slug '{slug}': {[m.name for m in matches]}")
    return matches[0]


def msgs_dir_for(room_dir: Path) -> Path:
    return room_dir / "msgs"


def load_room_meta(room_dir: Path) -> dict:
    meta_path = room_dir / "room.json"
    if not meta_path.exists():
        raise FileNotFoundError(f"Missing room.json in {room_dir}")
    return json.loads(meta_path.read_text(encoding="utf-8"))


def save_room_meta(room_dir: Path, meta: dict) -> None:
    meta_path = room_dir / "room.json"
    tmp_path = room_dir / ".room.json.tmp"
    tmp_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp_path.replace(meta_path)


def next_message_seq(msgs_dir: Path) -> int:
    seqs = []
    for p in msgs_dir.iterdir():
        if p.is_file() and p.suffix == ".md":
            m = MSG_FILE_RE.match(p.name)
            if m:
                seqs.append(int(m.group(1)))
    return (max(seqs) + 1) if seqs else 1


def supabase_request(method: str, path: str, payload: dict | None = None) -> dict | list:
    base_url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    api_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_ANON_KEY", "")
    if not base_url or not api_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY) are required for --supabase")
    url = f"{base_url}{path}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "apikey": api_key,
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:400]
        raise RuntimeError(f"Supabase {method} {path} failed ({exc.code}): {detail}") from exc


def cmd_init_room(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    rooms_dir = root / "01_rooms"
    rooms_dir.mkdir(parents=True, exist_ok=True)

    slug = slugify(args.slug or args.topic)
    existing = [p for p in rooms_dir.iterdir() if p.is_dir() and p.name.endswith(f"-{slug}")]
    if existing:
        print(f"Error: room with slug '{slug}' already exists: {existing[0].name}", file=sys.stderr)
        return 1

    participants = [canonical_ai(p) for p in args.participants.split(",") if p.strip()]
    for p in participants:
        if p not in VALID_SENDERS:
            print(f"Error: invalid participant '{p}'. Allowed: {', '.join(VALID_SENDERS)}", file=sys.stderr)
            return 1

    stamp = now_kst()
    folder_name = f"{stamp.strftime('%Y%m%d')}-{slug}"
    room_dir = rooms_dir / folder_name
    msgs_dir = msgs_dir_for(room_dir)
    msgs_dir.mkdir(parents=True, exist_ok=False)

    meta = {
        "slug": slug,
        "folder": folder_name,
        "topic": args.topic.strip(),
        "status": "open",
        "mode": args.mode,
        "max_rounds": args.max_rounds,
        "participants": participants,
        "context": (args.context or "").strip(),
        "supabase_room_id": None,
        "conclusion": None,
        "exported_at": None,
        "created_at": stamp.isoformat(),
        "updated_at": stamp.isoformat(),
    }

    topic_md = (
        f"# 토론 주제: {meta['topic']}\n\n"
        f"- **slug:** `{slug}`\n"
        f"- **생성 시각 (KST):** `{meta['created_at']}`\n"
        f"- **모드 / 최대 라운드:** `{meta['mode']}` / `{meta['max_rounds']}R`\n"
        f"- **참여 AI:** `{', '.join(participants)}`\n"
        f"- **규칙:** `msgs/`의 기존 파일 수정 금지, 파일명 `순번-YYYYMMDD-HHMM-ai이름.md`\n\n"
        f"## 배경 맥락\n\n{meta['context'] or '(00_context/ 최신 하비서 요약 참조)'}\n"
    )
    atomic_create_file(room_dir / "topic.md", topic_md)
    save_room_meta(room_dir, meta)

    if args.supabase:
        rows = supabase_request(
            "POST",
            "/rest/v1/rooms",
            {
                "slug": slug,
                "topic": meta["topic"],
                "status": "open",
                "mode": meta["mode"],
                "max_rounds": meta["max_rounds"],
                "participants": participants,
                "drive_path": f"ai-hub/01_rooms/{folder_name}",
            },
        )
        if isinstance(rows, list) and rows:
            meta["supabase_room_id"] = rows[0].get("id")
            save_room_meta(room_dir, meta)

    print(json.dumps({
        "ok": True,
        "room_dir": str(room_dir),
        "msgs_dir": str(msgs_dir),
        "slug": slug,
        "supabase_room_id": meta["supabase_room_id"],
    }, ensure_ascii=False))
    return 0


def cmd_append_msg(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    room_dir = find_room_dir(root, args.slug)
    msgs_dir = msgs_dir_for(room_dir)
    msgs_dir.mkdir(parents=True, exist_ok=True)
    meta = load_room_meta(room_dir)

    body = args.body
    if args.body_file:
        body = Path(args.body_file).read_text(encoding="utf-8")
    if not body or not body.strip():
        print("Error: message body cannot be empty", file=sys.stderr)
        return 1

    sender = canonical_ai(args.sender)
    if sender not in VALID_SENDERS:
        print(f"Error: invalid sender '{sender}'", file=sys.stderr)
        return 1
    if args.stance not in VALID_STANCES:
        print(f"Error: invalid stance '{args.stance}'", file=sys.stderr)
        return 1

    stamp = now_kst()
    ts_part = stamp.strftime("%Y%m%d-%H%M")
    created_file: Path | None = None
    seq = next_message_seq(msgs_dir)

    for _ in range(25):
        filename = f"{seq:03d}-{ts_part}-{sender}.md"
        candidate = msgs_dir / filename
        content = (
            f"---\n"
            f"seq: {seq:03d}\n"
            f"room_slug: {meta['slug']}\n"
            f"round: {args.round}\n"
            f"sender: {sender}\n"
            f"stance: {args.stance}\n"
            f"created_at: {stamp.isoformat()}\n"
            f"---\n\n"
            f"{body.strip()}\n"
        )
        try:
            atomic_create_file(candidate, content)
            created_file = candidate
            break
        except FileExistsError:
            seq += 1

    if created_file is None:
        print("Error: could not allocate unique message sequence number", file=sys.stderr)
        return 1

    if meta.get("status") == "open":
        meta["status"] = "debating"
    meta["updated_at"] = stamp.isoformat()
    save_room_meta(room_dir, meta)

    supabase_msg_id = None
    if args.supabase and meta.get("supabase_room_id"):
        rows = supabase_request(
            "POST",
            "/rest/v1/messages",
            {
                "room_id": meta["supabase_room_id"],
                "round": args.round,
                "sender": sender,
                "role_label": args.role_label or ROLE_BRIEFS.get(sender, sender),
                "stance": args.stance,
                "body": body.strip(),
                "metadata": {"file": created_file.name, "seq": seq},
            },
        )
        if isinstance(rows, list) and rows:
            supabase_msg_id = rows[0].get("id")

    print(json.dumps({"ok": True, "file": str(created_file), "filename": created_file.name, "seq": seq, "supabase_msg_id": supabase_msg_id}, ensure_ascii=False))
    return 0


def read_room_messages(room_dir: Path, limit: int = 12, max_chars_per_msg: int = 700) -> list[tuple[str, str]]:
    msgs_dir = msgs_dir_for(room_dir)
    if not msgs_dir.exists():
        return []
    msg_files = sorted(p for p in msgs_dir.iterdir() if p.is_file() and MSG_FILE_RE.match(p.name))
    selected = msg_files[-limit:] if limit > 0 else msg_files
    out = []
    for p in selected:
        raw = p.read_text(encoding="utf-8").strip()
        if len(raw) > max_chars_per_msg:
            raw = raw[:max_chars_per_msg] + "\n... (이하 생략)"
        out.append((p.name, raw))
    return out


def cmd_build_prompt(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    room_dir = find_room_dir(root, args.slug)
    meta = load_room_meta(room_dir)
    target = canonical_ai(args.target)
    if target not in ROLE_BRIEFS:
        print(f"Error: invalid target '{target}'. Allowed: {', '.join(ROLE_BRIEFS)}", file=sys.stderr)
        return 1

    msgs = read_room_messages(room_dir, limit=args.limit)
    history = "\n\n".join(f"### {name}\n{text}" for name, text in msgs) or "(아직 이전 발언이 없습니다 — 독립 초안으로 작성하세요.)"

    context_snippets = []
    ctx_dir = root / "00_context"
    if ctx_dir.exists():
        for p in sorted(ctx_dir.glob("*.md")):
            if "template" in p.name:
                continue
            snippet = p.read_text(encoding="utf-8").strip()[:500]
            if snippet:
                context_snippets.append(f"[{p.name}]\n{snippet}")
    ctx_block = "\n\n".join(context_snippets) if context_snippets else (meta.get("context") or "(추가 배경 맥락 없음)")

    prompt = f"""[ai-hub 공동 추론 요청]
- 토론방: `{meta['folder']}` (Round {args.round}/{meta['max_rounds']})
- 주제: {meta['topic']}
- 당신의 역할 (`{target}`): {ROLE_BRIEFS[target]}

[배경 맥락 (민감정보 제외)]
{ctx_block}

[지금까지의 토론 로그]
{history}

[답변 형식 — 한국어, 400자 내외로 핵심만]
- stance: 가설 / 근거 / 반론 / 맥락 / 합의 / 실행 중 하나 선택
- 핵심 주장: (1~2줄)
- 근거 또는 반박 포인트: (최대 3개 불릿)
- 다음 실행/확인 제안: (1줄)
"""
    print(prompt)
    return 0


def cmd_decide(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    room_dir = find_room_dir(root, args.slug)
    meta = load_room_meta(room_dir)

    if meta.get("exported_at") and not args.force:
        print(f"Error: room '{meta['slug']}' was already exported at {meta['exported_at']} (pass --force to re-export)", file=sys.stderr)
        return 2

    stamp = now_kst()
    date_tag = stamp.strftime("%Y%m%d")
    decisions_dir = root / "02_decisions"
    actions_dir = root / "99_actions"
    (actions_dir / "done").mkdir(parents=True, exist_ok=True)
    decisions_dir.mkdir(parents=True, exist_ok=True)

    actions: list[tuple[str, str]] = []
    for raw in args.action or []:
        if ":" not in raw:
            print(f"Error: action must use 'assignee:title' format: {raw}", file=sys.stderr)
            return 1
        assignee, title = raw.split(":", 1)
        assignee = canonical_ai(assignee)
        title = title.strip()
        if assignee not in VALID_ASSIGNEES or not title:
            print(f"Error: invalid action '{raw}'. Allowed assignees: {', '.join(VALID_ASSIGNEES)}", file=sys.stderr)
            return 1
        actions.append((assignee, title))

    suffix = f"-{stamp.strftime('%H%M%S')}" if args.force else ""
    decision_file = decisions_dir / f"{date_tag}-결론-{meta['slug']}{suffix}.md"
    ticket_files: list[str] = []

    for idx, (assignee, title) in enumerate(actions, start=1):
        t_name = f"{date_tag}-{idx:02d}-{assignee}-{meta['slug']}{suffix}.md"
        t_path = actions_dir / t_name
        t_content = (
            f"---\n"
            f"room_slug: {meta['slug']}\n"
            f"assignee: {assignee}\n"
            f"status: pending\n"
            f"created_at: {stamp.isoformat()}\n"
            f"---\n\n"
            f"# 실행 요청: {title}\n\n"
            f"- **담당:** `{assignee}`\n"
            f"- **결론 문서:** `ai-hub/02_decisions/{decision_file.name}`\n"
            f"- **결론 요약:** {args.conclusion.strip()}\n"
            f"- **완료 후 조치:** 이 파일을 `99_actions/done/`으로 이동\n"
        )
        atomic_create_file(t_path, t_content)
        ticket_files.append(t_name)

    msgs = read_room_messages(room_dir, limit=0, max_chars_per_msg=400)
    digest_lines = [f"- `{name}`: {text.splitlines()[-1][:120]}" for name, text in msgs] or ["- (기록된 발언 없음)"]
    action_lines = [f"- [{assignee}] {title} (`99_actions/{tf}`)" for (assignee, title), tf in zip(actions, ticket_files)] or ["- (후속 실행 항목 없음)"]

    decision_md = (
        f"---\n"
        f"room_slug: {meta['slug']}\n"
        f"status: decided\n"
        f"exported_at: {stamp.isoformat()}\n"
        f"drive_room_path: ai-hub/01_rooms/{meta['folder']}/msgs/\n"
        f"---\n\n"
        f"# 결론: {meta['topic']}\n\n"
        f"## 핵심 합의\n\n{args.conclusion.strip()}\n\n"
        f"## 담당자별 실행 요청\n\n" + "\n".join(action_lines) + "\n\n"
        f"## 참조 발언 요약 ({len(msgs)}건)\n\n" + "\n".join(digest_lines) + "\n"
    )
    atomic_create_file(decision_file, decision_md)

    gmail_subject = f"[하비서] ai-hub 결론 실행 요청 ({meta['slug']})"
    gmail_file = decisions_dir / f"{date_tag}-하비서메일-{meta['slug']}{suffix}.md"
    gmail_md = (
        f"Subject: {gmail_subject}\n"
        f"To: your-habiseo-inbox@example.com\n\n"
        f"room_slug: {meta['slug']}\n"
        f"status: decided\n"
        f"exported_at: {stamp.isoformat()}\n\n"
        f"[결정 요약]\n{args.conclusion.strip()}\n\n"
        f"[담당자별 실행 항목]\n" + "\n".join(action_lines) + "\n\n"
        f"[참고 Drive 경로]\nai-hub/02_decisions/{decision_file.name}\n"
    )
    atomic_create_file(gmail_file, gmail_md)

    meta["status"] = "decided"
    meta["conclusion"] = args.conclusion.strip()
    meta["exported_at"] = stamp.isoformat()
    meta["updated_at"] = stamp.isoformat()
    save_room_meta(room_dir, meta)

    if args.supabase and meta.get("supabase_room_id"):
        supabase_request(
            "PATCH",
            f"/rest/v1/rooms?id=eq.{meta['supabase_room_id']}",
            {
                "status": "decided",
                "conclusion": meta["conclusion"],
                "action_summary": "\n".join(action_lines),
                "exported_at": meta["exported_at"],
            },
        )
        for (assignee, title), tf in zip(actions, ticket_files):
            supabase_request(
                "POST",
                "/rest/v1/actions",
                {
                    "room_id": meta["supabase_room_id"],
                    "assignee": assignee,
                    "title": title,
                    "payload": {"ticket_file": tf},
                    "status": "exported",
                    "exported_at": meta["exported_at"],
                },
            )

    print(json.dumps({
        "ok": True,
        "decision_file": str(decision_file),
        "gmail_digest": str(gmail_file),
        "tickets": ticket_files,
        "exported_at": meta["exported_at"],
    }, ensure_ascii=False))
    return 0


def cmd_complete_action(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    actions_dir = root / "99_actions"
    done_dir = actions_dir / "done"
    done_dir.mkdir(parents=True, exist_ok=True)
    src = actions_dir / args.ticket
    if not src.exists():
        print(f"Error: ticket not found: {src}", file=sys.stderr)
        return 1
    dst = done_dir / src.name
    if dst.exists():
        print(f"Error: already completed: {dst}", file=sys.stderr)
        return 1
    shutil.move(str(src), str(dst))
    print(json.dumps({"ok": True, "moved_to": str(dst)}, ensure_ascii=False))
    return 0


def cmd_status(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    rooms = []
    rooms_dir = root / "01_rooms"
    if rooms_dir.exists():
        for p in sorted(rooms_dir.iterdir()):
            if p.is_dir() and (p / "room.json").exists():
                meta = load_room_meta(p)
                msgs_dir = msgs_dir_for(p)
                msg_count = len([f for f in msgs_dir.glob("*.md") if MSG_FILE_RE.match(f.name)]) if msgs_dir.exists() else 0
                rooms.append({
                    "slug": meta["slug"],
                    "folder": meta["folder"],
                    "topic": meta["topic"],
                    "status": meta["status"],
                    "messages": msg_count,
                    "exported_at": meta.get("exported_at"),
                })

    pending_actions = sorted(p.name for p in (root / "99_actions").glob("*.md") if p.name != "README.md") if (root / "99_actions").exists() else []
    done_actions = sorted(p.name for p in (root / "99_actions" / "done").glob("*.md")) if (root / "99_actions" / "done").exists() else []
    decisions = sorted(p.name for p in (root / "02_decisions").glob("*.md") if p.name != "README.md") if (root / "02_decisions").exists() else []

    report = {
        "root": str(root),
        "rooms": rooms,
        "decisions_count": len(decisions),
        "pending_actions": pending_actions,
        "done_actions_count": len(done_actions),
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"ai-hub root: {root}")
        print(f"Rooms ({len(rooms)}):")
        for r in rooms:
            exp = "exported" if r["exported_at"] else "not-exported"
            print(f"  - [{r['status']}] {r['folder']} ({r['messages']} msgs, {exp}) : {r['topic']}")
        print(f"Decisions: {len(decisions)} | Pending actions: {len(pending_actions)} | Done actions: {len(done_actions)}")
    return 0


def cmd_verify(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    errors: list[str] = []

    for sub in ("00_context", "01_rooms", "02_decisions", "99_actions", "99_actions/done"):
        if not (root / sub).is_dir():
            errors.append(f"Missing directory: {sub}")

    sql_path = root / "supabase" / "001_schema_rls_realtime.sql"
    if sql_path.exists():
        sql = sql_path.read_text(encoding="utf-8").lower()
        for token in ("enable row level security", "prevent_message_mutation", "supabase_realtime", "security_invoker", "exported_at", "'habiseo'"):
            if token not in sql:
                errors.append(f"SQL missing required guardrail: {token}")
    else:
        errors.append("Missing supabase/001_schema_rls_realtime.sql")

    for p in root.rglob("*"):
        if not p.is_file() or p.suffix not in (".md", ".py", ".sql", ".json", ".txt"):
            continue
        if "test_" in p.name:
            continue
        text = p.read_text(encoding="utf-8", errors="ignore")
        for pat in SECRET_PATTERNS:
            if pat.search(text):
                errors.append(f"Potential secret detected in {p.relative_to(root)}")

    rooms_dir = root / "01_rooms"
    if rooms_dir.exists():
        for room in sorted(rooms_dir.iterdir()):
            if not room.is_dir():
                continue
            msgs_dir = msgs_dir_for(room)
            if not msgs_dir.is_dir():
                errors.append(f"Room missing msgs/ directory: {room.name}")
                continue
            seqs: list[int] = []
            for f in msgs_dir.glob("*.md"):
                m = MSG_FILE_RE.match(f.name)
                if not m:
                    errors.append(f"Message filename violates 순번-YYYYMMDD-HHMM-ai.md: {room.name}/msgs/{f.name}")
                    continue
                s = int(m.group(1))
                if s in seqs:
                    errors.append(f"Duplicate sequence {s:03d} in {room.name}/msgs/")
                seqs.append(s)

    if errors:
        print(json.dumps({"ok": False, "errors": errors}, ensure_ascii=False, indent=2), file=sys.stderr)
        return 1
    print(json.dumps({"ok": True, "checked_root": str(root)}, ensure_ascii=False))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="ai-hub Drive-compatible multi-AI council CLI (v2)")
    parser.add_argument("--root", default=str(ROOT_DEFAULT), help="Path to ai-hub root folder")
    sub = parser.add_subparsers(dest="command", required=True)

    p_init = sub.add_parser("init-room", help="Create 01_rooms/YYYYMMDD-slug/msgs/")
    p_init.add_argument("topic")
    p_init.add_argument("--slug", default="")
    p_init.add_argument("--mode", default="council", choices=VALID_MODES)
    p_init.add_argument("--max-rounds", type=int, default=3)
    p_init.add_argument("--participants", default="gemini,claude,gpt,grok,habiseo,muse")
    p_init.add_argument("--context", default="")
    p_init.add_argument("--supabase", action="store_true")
    p_init.set_defaults(func=cmd_init_room)

    p_msg = sub.add_parser("append-msg", help="Append {seq:03d}-{YYYYMMDD-HHMM}-{ai}.md inside msgs/")
    p_msg.add_argument("slug")
    p_msg.add_argument("--sender", required=True, choices=VALID_SENDERS)
    p_msg.add_argument("--round", type=int, default=1)
    p_msg.add_argument("--stance", default="가설", choices=VALID_STANCES)
    p_msg.add_argument("--role-label", default="")
    p_msg.add_argument("--body", default="")
    p_msg.add_argument("--body-file", default="")
    p_msg.add_argument("--supabase", action="store_true")
    p_msg.set_defaults(func=cmd_append_msg)

    p_prompt = sub.add_parser("build-prompt", help="Build copyable prompt for free web AI / habiseo / muse")
    p_prompt.add_argument("slug")
    p_prompt.add_argument("--target", required=True, choices=tuple(ROLE_BRIEFS.keys()))
    p_prompt.add_argument("--round", type=int, default=1)
    p_prompt.add_argument("--limit", type=int, default=12)
    p_prompt.set_defaults(func=cmd_build_prompt)

    p_dec = sub.add_parser("decide", help="Finalize once -> 02_decisions/YYYYMMDD-결론-slug.md + 99_actions/")
    p_dec.add_argument("slug")
    p_dec.add_argument("--conclusion", required=True)
    p_dec.add_argument("--action", action="append", help="assignee:title (repeatable)")
    p_dec.add_argument("--force", action="store_true")
    p_dec.add_argument("--supabase", action="store_true")
    p_dec.set_defaults(func=cmd_decide)

    p_done = sub.add_parser("complete-action", help="Move an action ticket to 99_actions/done/")
    p_done.add_argument("ticket")
    p_done.set_defaults(func=cmd_complete_action)

    p_status = sub.add_parser("status", help="Show rooms and ticket summary")
    p_status.add_argument("--json", action="store_true")
    p_status.set_defaults(func=cmd_status)

    p_verify = sub.add_parser("verify", help="Verify README conventions, SQL guardrails, and secret hygiene")
    p_verify.set_defaults(func=cmd_verify)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
