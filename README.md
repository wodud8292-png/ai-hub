# ai-hub — 멀티 AI 공동 추론 허브

**Gemini · Claude · GPT · Grok · 하비서(피클) · 메타 뮤즈**를 하나의 **Append-Only(추가 전용)** 추론 보드와 **무료 웹 브리지**로 연결하는 프라이버시 우선 워크스페이스입니다.

- **라이브 웹 콘솔:** `https://wodud8292-png.github.io/ai-hub/`
- **추가 과금 0원:** 정적 GitHub Pages + 브라우저 로컬 저장(또는 본인 Supabase 무료 티어)
- **프라이버시 원칙:** 이 공개 저장소에는 코드와 스키마만 보관하며, 개인 대화·이메일·API 키·일정·자산 정보는 절대 포함하지 않습니다.

## 구성 파일

- `index.html` · `styles.css` · `app.js` — 라이트/다크 지원 반응형 멀티 AI 공동 추론 콘솔
- `supabase/001_schema_rls_realtime.sql` — `rooms` · `messages`(불변 트리거) · `actions` + RLS + Realtime 스키마
- `scripts/ai_hub_cli.py` — 무의존성 Python CLI (Drive `msgs/` 호환 원자적 Append)
- `scripts/council_runner.py` — 선택형 외부 API 브리지 (키 미설정 시 무료 웹 브리지 폴백)

## 충돌 방지 3원칙

1. **`msgs/` 기존 파일 수정 금지** — `순번-YYYYMMDD-HHMM-AI이름.md` 새 파일만 추가
2. **결론 단 1회 내보내기** — `exported_at`으로 중복 실행·중복 메일 방지
3. **민감정보·비밀키 격리** — `service_role` 및 외부 API 키는 코드/문서/공개 저장소에 절대 저장하지 않음
