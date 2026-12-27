-- 仅在条件更新确实推进代次时清理数据，任何删除失败都会回滚整个事务
CREATE TRIGGER reset_account_history AFTER UPDATE OF epoch ON account_state
WHEN NEW.epoch > OLD.epoch
BEGIN
    DELETE FROM album_items WHERE user_id = NEW.user_id;
    DELETE FROM score_history WHERE user_id = NEW.user_id;
    DELETE FROM mutation_receipts WHERE user_id = NEW.user_id;
END;
