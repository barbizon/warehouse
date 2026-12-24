-- Updates were removed from the product. The plan switch that allowed them now decides whether the
-- warehouse's owners get notifications from the site. (The old announcements table is left unused.)
ALTER TABLE plans RENAME COLUMN news TO notify;
ALTER TABLE warehouses RENAME COLUMN allow_news TO allow_notify;
