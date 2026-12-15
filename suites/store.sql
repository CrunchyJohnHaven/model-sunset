CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, city TEXT, signup_date TEXT);
CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, category TEXT, price REAL);
CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), order_date TEXT, status TEXT);
CREATE TABLE order_items (order_id INTEGER REFERENCES orders(id), product_id INTEGER REFERENCES products(id), quantity INTEGER);
INSERT INTO customers VALUES (1,'Ana Ruiz','Boston','2025-01-10'),(2,'Ben Cole','Denver','2025-03-22'),(3,'Chloe Kim','Boston','2025-06-05'),(4,'Dev Patel','Austin','2026-01-15'),(5,'Eve Moss','Denver','2026-02-28'),(6,'Finn Lake','Seattle','2026-05-02'),(7,'Gia Rossi','Boston','2026-07-01');
INSERT INTO products VALUES (1,'Trail Shoe','footwear',120.0),(2,'Rain Jacket','outerwear',180.0),(3,'Wool Socks','accessories',18.0),(4,'Day Pack','bags',75.0),(5,'Fleece','outerwear',95.0),(6,'Sandal','footwear',60.0);
INSERT INTO orders VALUES (1,1,'2026-01-05','shipped'),(2,1,'2026-02-11','shipped'),(3,2,'2026-02-14','cancelled'),(4,3,'2026-03-01','shipped'),(5,4,'2026-03-09','pending'),(6,5,'2026-03-20','shipped'),(7,2,'2026-04-02','shipped'),(8,6,'2026-05-10','pending'),(9,3,'2026-05-18','shipped'),(10,1,'2026-06-01','returned');
INSERT INTO order_items VALUES (1,1,1),(1,3,3),(2,2,1),(3,4,1),(4,5,2),(4,3,2),(5,1,1),(5,6,1),(6,2,1),(7,3,5),(8,4,1),(8,5,1),(9,1,2),(10,6,1);
