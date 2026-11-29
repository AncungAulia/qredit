-- Retired vaults: a business can move to a fresh vault of the same version. The old row stays readable (old
-- orders still settle and reclaim) but is hidden from listings and skipped by the relayer and the window keeper.
alter table qredit.businesses add column retired boolean not null default false;
drop index qredit.businesses_slug_version_idx;
create unique index businesses_slug_version_live_idx on qredit.businesses (slug, version) where not retired;
