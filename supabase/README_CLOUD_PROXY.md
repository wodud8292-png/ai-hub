# ai-hub 클라우드 키 프록시 설정 (무료 · 3분 완성)

핸드폰·다른 PC·새 브라우저에서 **Gemini API 키를 다시 입력하지 않고** 이메일 매직링크 로그인 한 번으로 6명 AI 단톡방 + 대화 기록 동기화를 바로 쓰기 위한 가이드입니다.

> API 키는 공개 GitHub이나 브라우저에 저장되지 않고 **Supabase Secrets(암호화)** 에만 저장됩니다.

## 1단계 · 무료 Supabase 프로젝트 & DB 스키마
1. [supabase.com](https://supabase.com)에서 무료 프로젝트 생성 (영구 무료 계정 권장)
2. 왼쪽 **SQL Editor** → New query → `ai-hub` 사이트의 **`⚙️ → SQL 스키마 복사`** 내용을 붙여넣고 **Run**
3. **Authentication → URL Configuration** → `Site URL` 및 `Redirect URLs`에 `https://wodud8292-png.github.io/ai-hub/` 추가

## 2단계 · Edge Function(`ai-hub-chat`) 배포 (CLI 설치 불필요)
1. Supabase 왼쪽 **Edge Functions → Deploy a new function → Via Editor**
2. 함수 이름을 **`ai-hub-chat`** 으로 입력
3. `ai-hub` 사이트의 **`⚙️ → Edge Function 복사`** 내용(`supabase/functions/ai-hub-chat/index.ts`)을 그대로 붙여넣고 **Deploy**

*(선택 — CLI 배포 시)*
```bash
supabase functions deploy ai-hub-chat
```

## 3단계 · 비밀 키(Secrets) 등록
Supabase 왼쪽 **Edge Functions → Secrets** (또는 Project Settings → Edge Functions → Secrets)에 아래 값을 추가:
- **`GEMINI_API_KEY`** *(필수)*: Google AI Studio 무료 키 (또는 `OPENROUTER_API_KEY`)
- **`ALLOWED_EMAILS`** *(강력 권장)*: 본인 로그인 이메일 주소 (쉼표 구분 가능). 이 값이 있으면 **다른 사람이 가입해도 내 API 한도를 절대 쓸 수 없습니다.**

*(선택 — CLI 등록 시)*
```bash
supabase secrets set GEMINI_API_KEY="여기에_키" ALLOWED_EMAILS="본인메일@example.com"
```

## 4단계 · PC·핸드폰에서 연결 (기기당 1번)
1. `https://wodud8292-png.github.io/ai-hub/` 열기 → 우측 상단 **`⚙️`**
2. **`2. Supabase 실시간 동기화 + 클라우드 키`**에 **Project URL**과 **Anon / Publishable Key**(`service_role` 절대 금지!) 입력 → **연결 확인**
3. 본인 이메일로 **매직링크 메일 받기** → 메일 링크 클릭
4. 상단 상태 배지가 **`클라우드 AI+DB`** (초록불)로 바뀌면 완료! 이제 **1번 칸의 브라우저 API 키는 비워 두어도 됩니다.**

## 보안 & 무료 티어 참고
- 무료 티어 Edge Functions: 월 50만 회 호출 / DB: 7일 미사용 시 자동 일시정지(대시보드에서 클릭 1번으로 재개)
- 무료 Gemini API 티어 프롬프트는 Google 모델 개선에 활용될 수 있으니 계좌·주소·전화·비밀번호 등 민감정보는 입력하지 마세요.
