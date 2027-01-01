#!/usr/bin/env python3
"""Optional external API bridge for GPT / Grok / Meta Muse.

Strictly reads API keys from environment variables (Antigravity Network secrets).
Never stores secrets in code or files. When a key is missing, returns a free-tier
copy-paste fallback instruction instead of failing hard.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request

PROVIDERS = {
    "gpt": {
        "env_key": "OPENAI_API_KEY",
        "base_url": "https://api.openai.com/v1/chat/completions",
        "default_model": "gpt-4o-mini",
        "free_fallback": "ChatGPT 무료 웹에서 build-prompt 출력값을 붙여넣고 답변을 append-msg로 추가하세요.",
    },
    "grok": {
        "env_key": "XAI_API_KEY",
        "base_url": "https://api.x.ai/v1/chat/completions",
        "default_model": "grok-2-latest",
        "free_fallback": "Grok 무료 웹에서 build-prompt 출력값을 붙여넣고 답변을 append-msg로 추가하세요.",
    },
    "openrouter": {
        "env_key": "OPENROUTER_API_KEY",
        "base_url": "https://openrouter.ai/api/v1/chat/completions",
        "default_model": "openai/gpt-4o-mini",
        "free_fallback": "OpenRouter 무료 모델(예: :free 태그) 또는 웹 무료 브리지를 사용하세요.",
    },
}


def call_provider(provider: str, prompt: str, model: str | None = None, timeout: int = 30) -> dict:
    cfg = PROVIDERS[provider]
    key = os.environ.get(cfg["env_key"], "").strip()
    if not key:
        return {
            "ok": False,
            "mode": "free_bridge_fallback",
            "provider": provider,
            "reason": f"{cfg['env_key']} not set",
            "instruction": cfg["free_fallback"],
        }

    chosen_model = model or cfg["default_model"]
    payload = {
        "model": chosen_model,
        "messages": [
            {"role": "system", "content": "당신은 ai-hub 멀티 AI 추론 위원회 멤버입니다. 한국어로 간결하고 근거 중심으로 답하세요."},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.4,
        "max_tokens": 500,
    }
    req = urllib.request.Request(
        cfg["base_url"],
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            text = data["choices"][0]["message"]["content"]
            return {"ok": True, "mode": "live_api", "provider": provider, "model": chosen_model, "content": text}
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")[:300]
        return {"ok": False, "mode": "api_error", "provider": provider, "status": exc.code, "reason": body}


def main() -> int:
    parser = argparse.ArgumentParser(description="Optional API bridge for ai-hub external models")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("doctor", help="Check which API keys are configured vs free bridge fallback")

    p_ask = sub.add_parser("ask", help="Call configured provider or return free fallback")
    p_ask.add_argument("provider", choices=tuple(PROVIDERS.keys()))
    p_ask.add_argument("--prompt", required=True)
    p_ask.add_argument("--model", default="")

    args = parser.parse_args()
    if args.cmd == "doctor":
        status = {
            name: {
                "env_key": cfg["env_key"],
                "configured": bool(os.environ.get(cfg["env_key"], "").strip()),
                "fallback": cfg["free_fallback"],
            }
            for name, cfg in PROVIDERS.items()
        }
        status["gemini_claude_in_antigravity"] = {
            "configured": True,
            "note": "Google AI Pro 내장 /swarm 사용 (별도 API 키 불필요)",
        }
        print(json.dumps(status, ensure_ascii=False, indent=2))
        return 0

    res = call_provider(args.provider, args.prompt, args.model or None)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0 if res["ok"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
