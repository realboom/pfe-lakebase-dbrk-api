-- Sample data so a fresh dev environment returns something.
-- Seed scripts run only when SEED_SAMPLE_DATA=true (dev). They are journaled as seed/<file>.
INSERT INTO app.items (item_id, name, category) VALUES
    ('ITEM-1001', 'Alpha sample', 'standard'),
    ('ITEM-1002', 'Bravo sample', 'standard'),
    ('ITEM-1003', 'Charlie sample', 'premium')
ON CONFLICT (item_id) DO NOTHING;

INSERT INTO app.item_scores (item_id, score_type, score, scored_on, comments) VALUES
    ('ITEM-1001', 'risk', 1.250, '2026-01-15', 'baseline'),
    ('ITEM-1001', 'risk', 1.410, '2026-07-01', 'mid-year'),
    ('ITEM-1002', 'risk', 0.870, '2026-03-20', NULL),
    ('ITEM-1003', 'risk', 2.105, '2026-05-05', 'flagged for review');
