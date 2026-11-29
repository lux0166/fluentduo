CREATE TABLE first_purchase_order_mentors (
    order_id UUID PRIMARY KEY REFERENCES payment_orders(id),
    mentor_id UUID NOT NULL REFERENCES teacher_profiles(user_id)
);

GRANT SELECT ON first_purchase_order_mentors TO app_reader;
GRANT INSERT ON first_purchase_order_mentors TO app_writer;
