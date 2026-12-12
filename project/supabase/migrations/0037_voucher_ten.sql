-- New vouchers take 10% off by default (owner, 12 Dec 2026; was 25%). Codes made before keep their own percent.
alter table vouchers alter column percent set default 10;
