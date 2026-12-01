create table if not exists public.email_otp_challenges (
  email text primary key,
  salt text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts smallint not null default 0 check (attempts between 0 and 5),
  created_at timestamptz not null default now()
);

alter table public.email_otp_challenges enable row level security;
revoke all on table public.email_otp_challenges from anon, authenticated;
grant all on table public.email_otp_challenges to service_role;

create or replace function public.verify_email_otp(
  input_email text,
  input_salt text,
  input_code_hash text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  challenge public.email_otp_challenges%rowtype;
begin
  select * into challenge
  from public.email_otp_challenges
  where email = input_email
  for update;

  if not found then
    return 'missing';
  end if;

  if challenge.expires_at <= now() then
    delete from public.email_otp_challenges where email = input_email;
    return 'expired';
  end if;

  if challenge.attempts >= 5 then
    delete from public.email_otp_challenges where email = input_email;
    return 'locked';
  end if;

  if challenge.salt <> input_salt then
    return 'missing';
  end if;

  if challenge.code_hash = input_code_hash then
    delete from public.email_otp_challenges where email = input_email;
    return 'verified';
  end if;

  update public.email_otp_challenges
  set attempts = attempts + 1
  where email = input_email;
  return 'incorrect';
end;
$$;

revoke all on function public.verify_email_otp(text, text, text) from public, anon, authenticated;
grant execute on function public.verify_email_otp(text, text, text) to service_role;
