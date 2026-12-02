CREATE INDEX IF NOT EXISTS "wallets_guild_leaderboard_idx" ON "wallets" USING btree ("guild_id","left_server","balance" DESC,"total_earned" DESC,"user_id");
