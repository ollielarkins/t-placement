-- T-Placement's pause on a listing lasts while the listing is full (confirmation round of #10
-- high).
--
-- A listing T-Placement has paused stays paused until T-Placement makes it live again
-- (20261204102200). But the pause was dropped whenever the listing stopped being paused,
-- including when it closed only because every place was taken. So the employer lowered the
-- places to the number already taken, the listing closed "because full" and the pause went;
-- when a place came free (the student cancelled, or the college refused the placement),
-- free_listing_place reopened the listing as paused with no record that T-Placement had paused
-- it, and the employer made it live, offered a place and a student accepted. T-Placement was
-- not told.
--
-- Now T-Placement's pause goes only when the listing cannot come back under it:
--   * T-Placement makes the listing live (only T-Placement can while the pause stands);
--   * the listing is closed for good: closed while not full, or a full listing closed again
--     (the closed-to-closed step of set_listing_status), by the employer or by T-Placement.
-- A listing that closes because it is full keeps the pause, so a place coming free reopens it
-- still paused by T-Placement, and the employer cannot make it live. A suspension pauses only
-- live listings and the employer being verified again changes no listing, so both leave
-- T-Placement's pause where it is, as before.

-- As in 20261204102200, except that a listing closed because it is full keeps the pause.
create or replace function private.end_listing_pause()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.status = 'live' or (new.status = 'closed' and not new.closed_because_full))
     and (old.status, old.closed_because_full) is distinct from (new.status, new.closed_because_full) then
    delete from public.listing_pauses where listing_id = new.id;
  end if;
  return null;
end;
$$;

revoke all on function private.end_listing_pause() from public, anon, authenticated;
