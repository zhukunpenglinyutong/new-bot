CREATE UNIQUE INDEX "flow_install_unique" ON "flow_install" USING btree ("flow_id","user_id","local_bot_id");
