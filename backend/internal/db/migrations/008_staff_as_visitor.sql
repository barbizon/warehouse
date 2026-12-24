-- Staff can also act as visitors (ask, mark interest) with the same sign-in.
-- Each staff account gets one hidden visitor profile, made the first time it is needed.
-- Its email is 'staff:<id>' and its password hash is '!', so nobody can sign in to it directly.
ALTER TABLE visitors ADD COLUMN staff_id UUID UNIQUE REFERENCES staff_accounts(id) ON DELETE CASCADE;
