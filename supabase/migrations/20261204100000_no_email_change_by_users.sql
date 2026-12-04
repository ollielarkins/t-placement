-- A sign-in address cannot be changed by its user, and a password never follows an account
-- to a new address.
--
-- The hole (shown against Supabase Auth): a signed-in user can ask Auth to change their
-- address to anyone else's (PUT /auth/v1/user with an email). Auth then emails that person
-- a genuine "Confirm your new email address" link. One click by them, and the attacker's
-- account (attacker's password, attacker's sessions) carries their address. Everything here
-- that trusts auth.users.email then serves the attacker: my_invitations() and
-- accept_invitation() hand over an invitation sent to the victim, and
-- complete_student_onboarding() confirms a college link from the address's domain.
--
-- T-Placement does not offer changing a sign-in address, so the database refuses it:
--   * Auth keeps the address a user has asked for in auth.users.email_change. Writing an
--     address there is refused, so no such request can start.
--   * A request that was already waiting when this rule arrived cannot be finished: moving
--     the waiting address into auth.users.email is refused too.
--
-- T-Placement itself can still change someone's address (the Auth admin API and trusted
-- database roles write auth.users.email directly, which the checks above leave alone).
-- When that happens the account is treated as if its address had not been proved yet: the
-- password is cleared and every session is deleted, so nobody can go on signing in with
-- what they had before. The owner of the new address gets in through a password reset or
-- sign-in link sent to it. A password set in the same request as the new address is kept
-- (an admin setting both at once).
--
-- Limits worth knowing:
--   * Auth sends its email before it writes to the database, so a "Confirm your new email
--     address" message can still reach an inbox. Its link is dead.
--   * An access token already issued stays good until it runs out (an hour at most).
--   * Only Auth and trusted database roles can write to auth.users, so nobody can use the
--     transaction marker below to keep a password they should lose.

create function private.protect_auth_user_email()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  asked_for text := coalesce(new.email_change, '');
  was_waiting text := coalesce(old.email_change, '');
  passwords_set text := coalesce(current_setting('tplacement.passwords_set', true), '');
begin
  if asked_for <> '' and asked_for is distinct from was_waiting then
    raise exception 'Email addresses cannot be changed. Contact T-Placement.' using errcode = 'P0001';
  end if;

  if old.email is not null and lower(new.email) is distinct from lower(old.email) then
    if was_waiting <> '' and lower(new.email) = lower(was_waiting) then
      raise exception 'Email addresses cannot be changed. Contact T-Placement.' using errcode = 'P0001';
    end if;
    if new.encrypted_password is not distinct from old.encrypted_password
       and position(old.id::text in passwords_set) = 0 then
      new.encrypted_password := null;
    end if;
    delete from auth.sessions s where s.user_id = old.id;
  end if;

  -- Remember a password set in this transaction, so that a new address written after it in
  -- the same request does not clear it. Past 100 users in one transaction it stops
  -- remembering, which only means those passwords are cleared.
  if new.encrypted_password is not null
     and new.encrypted_password is distinct from old.encrypted_password
     and char_length(passwords_set) < 3700 then
    perform set_config('tplacement.passwords_set', passwords_set || old.id::text || ' ', true);
  end if;

  return new;
end;
$$;

revoke all on function private.protect_auth_user_email() from public, anon, authenticated;

create trigger protect_auth_user_email before update on auth.users
  for each row execute function private.protect_auth_user_email();
