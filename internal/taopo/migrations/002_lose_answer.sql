-- Lets a visitor see why a message can arrive twice: the shop takes the next one,
-- but the connection drops before its answer gets back.
ALTER TABLE shop.shops ADD COLUMN lose_next_answer boolean NOT NULL DEFAULT false;
