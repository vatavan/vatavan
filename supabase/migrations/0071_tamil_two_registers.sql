-- 0071: Tamil gets two family-word registers (Dec 2026). 'tamil' now uses the words most Tamil homes use
-- (Kanavar, Anni, Athaan, Mama for Athai's husband); 'tamil_iyer' keeps the Iyer and Iyengar words
-- (Aathukaarar, Manni, Athimber). The family's traditions may now be 'tamil_iyer'.

alter table public.family_info drop constraint if exists family_info_community_check;
alter table public.family_info add constraint family_info_community_check
  check (community is null or community in ('hindi', 'punjabi', 'bengali', 'marathi', 'gujarati', 'urdu', 'tamil', 'tamil_iyer',
    'telugu', 'kannada', 'malayalam', 'odia', 'assamese', 'konkani', 'sindhi', 'kashmiri', 'parsi', 'goan_catholic',
    'syrian_christian', 'nepali', 'manipuri', 'khasi', 'mizo', 'tulu', 'kodava', 'anglo_indian', 'bohra', 'khoja', 'english'));
