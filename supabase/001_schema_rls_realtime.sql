-- =====================================================================
-- ai-hub · Supabase 실시간 멀티 AI 추론 허브 스키마 (v2 · 하비서 README 정합)
-- 특징: Append-Only 불변성 강제, 중복 Export 방지, RLS 보안, Realtime
-- =====================================================================

create extension if not exists pgcrypto;

-- 1) 토론방 (rooms)
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  topic text not null check (length(trim(topic)) > 0),
  status text not null default 'open'
    check (status in ('open', 'debating', 'decided', 'archived')),
  mode text not null default 'council'
    check (mode in ('council', 'debate', 'freeform')),
  max_rounds int not null default 3 check (max_rounds between 1 and 10),
  participants text[] not null default array['user','gemini','claude','gpt','grok','habiseo','muse'],
  conclusion text,
  action_summary text,
  drive_path text,
  exported_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) 발언 로그 (messages) - 수정/삭제 절대 불가, INSERT 전용
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  round int not null default 1 check (round >= 0),
  sender text not null
    check (sender in ('user', 'gemini', 'claude', 'gpt', 'grok', 'habiseo', 'pickle', 'muse', 'helium', 'system')),
  role_label text not null default '',
  stance text not null default '메모'
    check (stance in ('질문', '가설', '근거', '반론', '맥락', '합의', '실행', '메모')),
  body text not null check (length(trim(body)) > 0),
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- 3) 실행 티켓 (actions) - 하비서(피클)·뮤즈·캘린더·메일·사용자 후속 실행 큐
create table if not exists public.actions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  assignee text not null
    check (assignee in ('habiseo', 'pickle', 'muse', 'calendar', 'gmail', 'user', 'gemini', 'claude')),
  title text not null check (length(trim(title)) > 0),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'exported', 'done', 'cancelled')),
  exported_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- 인덱스
create index if not exists idx_rooms_status_created
  on public.rooms (status, created_at desc);

create index if not exists idx_rooms_pending_export
  on public.rooms (created_at asc)
  where status = 'decided' and exported_at is null;

create index if not exists idx_messages_room_created
  on public.messages (room_id, created_at asc);

create index if not exists idx_messages_room_round
  on public.messages (room_id, round, created_at asc);

create index if not exists idx_actions_status_assignee
  on public.actions (status, assignee, created_at desc);

-- updated_at 자동 갱신 트리거 (rooms 전용)
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_rooms_updated_at on public.rooms;
create trigger trg_rooms_updated_at
  before update on public.rooms
  for each row execute function public.touch_updated_at();

-- messages 불변성(Append-Only) 트리거: UPDATE/DELETE 원천 차단
create or replace function public.prevent_message_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ai-hub messages table is append-only (% blocked)', tg_op
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_messages_no_update on public.messages;
create trigger trg_messages_no_update
  before update on public.messages
  for each row execute function public.prevent_message_mutation();

drop trigger if exists trg_messages_no_delete on public.messages;
create trigger trg_messages_no_delete
  before delete on public.messages
  for each row execute function public.prevent_message_mutation();

-- 중복 내보내기 방지용 뷰 (security_invoker로 RLS 존중)
create or replace view public.v_pending_exports
with (security_invoker = true) as
select
  r.id,
  r.slug,
  r.topic,
  r.conclusion,
  r.action_summary,
  r.drive_path,
  r.updated_at
from public.rooms r
where r.status = 'decided'
  and r.exported_at is null;

-- Row Level Security (RLS) 활성화: anon 무단 읽기/쓰기 전면 차단
alter table public.rooms enable row level security;
alter table public.messages enable row level security;
alter table public.actions enable row level security;

-- 권한 회수 (최소 권한 원칙)
revoke all on table public.rooms from anon;
revoke all on table public.messages from anon;
revoke all on table public.actions from anon;
revoke update, delete on table public.messages from authenticated;

-- 인증 사용자(본인 계정) 정책
drop policy if exists "rooms_select_owner" on public.rooms;
create policy "rooms_select_owner"
  on public.rooms for select
  to authenticated
  using (created_by = (select auth.uid()));

drop policy if exists "rooms_insert_owner" on public.rooms;
create policy "rooms_insert_owner"
  on public.rooms for insert
  to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists "rooms_update_owner" on public.rooms;
create policy "rooms_update_owner"
  on public.rooms for update
  to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

drop policy if exists "messages_select_owner" on public.messages;
create policy "messages_select_owner"
  on public.messages for select
  to authenticated
  using (
    exists (
      select 1 from public.rooms r
      where r.id = room_id and r.created_by = (select auth.uid())
    )
  );

drop policy if exists "messages_insert_owner" on public.messages;
create policy "messages_insert_owner"
  on public.messages for insert
  to authenticated
  with check (
    exists (
      select 1 from public.rooms r
      where r.id = room_id and r.created_by = (select auth.uid())
    )
  );

drop policy if exists "actions_select_owner" on public.actions;
create policy "actions_select_owner"
  on public.actions for select
  to authenticated
  using (
    exists (
      select 1 from public.rooms r
      where r.id = room_id and r.created_by = (select auth.uid())
    )
  );

drop policy if exists "actions_insert_owner" on public.actions;
create policy "actions_insert_owner"
  on public.actions for insert
  to authenticated
  with check (
    exists (
      select 1 from public.rooms r
      where r.id = room_id and r.created_by = (select auth.uid())
    )
  );

drop policy if exists "actions_update_owner" on public.actions;
create policy "actions_update_owner"
  on public.actions for update
  to authenticated
  using (
    exists (
      select 1 from public.rooms r
      where r.id = room_id and r.created_by = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.rooms r
      where r.id = room_id and r.created_by = (select auth.uid())
    )
  );

-- Supabase Realtime publication 등록 (중복 실행 안전)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
    ) then
      alter publication supabase_realtime add table public.rooms;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
    ) then
      alter publication supabase_realtime add table public.messages;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'actions'
    ) then
      alter publication supabase_realtime add table public.actions;
    end if;
  end if;
end $$;
