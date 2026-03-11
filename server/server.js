// ============================================================
//  RinczCafe POS — Express API Server
//  Node.js + Express + mysql2
//  Port: 4000
// ============================================================

const express = require('express');
const mysql   = require('mysql2/promise');
const cors    = require('cors');

const app  = express();
const PORT = 4000;

// ── Middleware ──────────────────────────────────────────────
app.use(cors());
app.use(express.json());

// ── DB Connection Pool ──────────────────────────────────────
// ⚠️  แก้ host / user / password / database ให้ตรงกับเครื่องคุณ
const pool = mysql.createPool({
  host:     'localhost',
  user:     'root',
  password: '123456',          // ← ใส่ password MySQL ของคุณ
  database: 'cafe_pos',
  waitForConnections: true,
  connectionLimit:    10,
  charset: 'utf8mb4',
});

// ── Health Check ────────────────────────────────────────────
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, message: 'DB connected ✅' });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

// ════════════════════════════════════════════════════════════
//  PRODUCTS
// ════════════════════════════════════════════════════════════

// GET /api/products  — ดึงเมนูทั้งหมด (filter: ?category=Coffee)
app.get('/api/products', async (req, res) => {
  try {
    const { category } = req.query;
    let sql    = 'SELECT * FROM products ORDER BY category, id';
    let params = [];
    if (category) {
      sql    = 'SELECT * FROM products WHERE category = ? ORDER BY id';
      params = [category];
    }
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/products/:id
app.get('/api/products/:id', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM products WHERE id = ?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/products  — เพิ่มเมนูใหม่
app.post('/api/products', async (req, res) => {
  try {
    const { name, name_en='', description='', category='Coffee', emoji='☕', cost=0, price, recommend=0 } = req.body;
    if (!name || price == null) return res.status(400).json({ error: 'name และ price จำเป็น' });
    const [result] = await pool.query(
      'INSERT INTO products (name,name_en,description,category,emoji,cost,price,recommend) VALUES (?,?,?,?,?,?,?,?)',
      [name, name_en, description, category, emoji, cost, price, recommend ? 1 : 0]
    );
    res.status(201).json({ id: result.insertId, message: 'เพิ่มเมนูสำเร็จ' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/products/:id  — แก้ไขเมนู
app.put('/api/products/:id', async (req, res) => {
  try {
    const fields = ['name','name_en','description','category','emoji','cost','price','sold_out','recommend'];
    const updates = [];
    const params  = [];
    fields.forEach(f => {
      if (req.body[f] !== undefined) {
        updates.push(`${f} = ?`);
        params.push(req.body[f]);
      }
    });
    if (!updates.length) return res.status(400).json({ error: 'ไม่มีข้อมูลให้อัปเดต' });
    params.push(req.params.id);
    await pool.query(`UPDATE products SET ${updates.join(', ')} WHERE id = ?`, params);
    res.json({ message: 'อัปเดตเมนูสำเร็จ' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/products/:id  — ลบเมนู
app.delete('/api/products/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM products WHERE id = ?', [req.params.id]);
    res.json({ message: 'ลบเมนูสำเร็จ' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ════════════════════════════════════════════════════════════
//  ORDERS
// ════════════════════════════════════════════════════════════

// GET /api/orders  — ดึง orders ทั้งหมด พร้อม items
// ?status=waiting|cooking|done
app.get('/api/orders', async (req, res) => {
  try {
    const { status } = req.query;
    let sql    = 'SELECT * FROM orders WHERE status != "paid" AND status != "cancelled" ORDER BY created_at DESC';
    let params = [];
    if (status) {
      sql    = 'SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC';
      params = [status];
    }
    const [orders] = await pool.query(sql, params);

    // ดึง items ของแต่ละ order
    if (orders.length) {
      const ids = orders.map(o => o.id);
      const [items] = await pool.query(
        'SELECT * FROM order_items WHERE order_id IN (?)',
        [ids]
      );
      orders.forEach(o => {
        o.items = items.filter(i => i.order_id === o.id);
      });
    }
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/orders  — สร้าง order ใหม่
// Body: { table_name, items: [{product_id, product_name, note, price, qty}] }
app.post('/api/orders', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const { table_name, items = [] } = req.body;
    if (!table_name || !items.length) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ error: 'table_name และ items จำเป็น' });
    }

    const total = items.reduce((s, i) => s + (i.price * (i.qty || 1)), 0);
    const [result] = await conn.query(
      'INSERT INTO orders (table_name, status, total_amount) VALUES (?, "waiting", ?)',
      [table_name, total]
    );
    const orderId = result.insertId;

    for (const item of items) {
      await conn.query(
        'INSERT INTO order_items (order_id, product_id, product_name, note, price, qty) VALUES (?,?,?,?,?,?)',
        [orderId, item.product_id || null, item.product_name, item.note || '', item.price, item.qty || 1]
      );
    }

    await conn.commit();
    conn.release();
    res.status(201).json({ id: orderId, message: 'สร้าง order สำเร็จ' });
  } catch (err) {
    await conn.rollback();
    conn.release();
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/orders/:id/status  — เปลี่ยนสถานะ order
// Body: { status: "waiting"|"cooking"|"done"|"paid"|"cancelled" }
app.put('/api/orders/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    const valid = ['waiting','cooking','done','paid','cancelled'];
    if (!valid.includes(status)) return res.status(400).json({ error: 'status ไม่ถูกต้อง' });
    await pool.query('UPDATE orders SET status = ? WHERE id = ?', [status, req.params.id]);
    res.json({ message: 'อัปเดตสถานะสำเร็จ' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/orders/:id  — ยกเลิก order
app.delete('/api/orders/:id', async (req, res) => {
  try {
    await pool.query('UPDATE orders SET status = "cancelled" WHERE id = ?', [req.params.id]);
    res.json({ message: 'ยกเลิก order สำเร็จ' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ════════════════════════════════════════════════════════════
//  PAYMENT
// ════════════════════════════════════════════════════════════

// POST /api/payment
// Body: { order_ids: [1,2,3], payment_method: "cash"|"qr" }
app.post('/api/payment', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const { order_ids = [], payment_method } = req.body;
    if (!order_ids.length || !payment_method) {
      await conn.rollback(); conn.release();
      return res.status(400).json({ error: 'order_ids และ payment_method จำเป็น' });
    }

    // หา total จาก DB
    const [orders] = await conn.query(
      'SELECT SUM(total_amount) AS grand_total FROM orders WHERE id IN (?)',
      [order_ids]
    );
    const grandTotal = orders[0].grand_total || 0;

    // อัปเดตสถานะ + บันทึกวิธีชำระ
    await conn.query(
      'UPDATE orders SET status = "paid", payment_method = ? WHERE id IN (?)',
      [payment_method, order_ids]
    );

    await conn.commit();
    conn.release();
    res.json({ message: 'ชำระเงินสำเร็จ ✅', grand_total: grandTotal });
  } catch (err) {
    await conn.rollback();
    conn.release();
    res.status(500).json({ error: err.message });
  }
});

// ════════════════════════════════════════════════════════════
//  DASHBOARD STATS
// ════════════════════════════════════════════════════════════

// GET /api/stats/today
app.get('/api/stats/today', async (req, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

    const [[sales]] = await pool.query(
      `SELECT COALESCE(SUM(total_amount),0) AS revenue,
              COUNT(*) AS order_count
       FROM orders
       WHERE status = 'paid' AND DATE(created_at) = ?`, [today]
    );

    const [[avgBill]] = await pool.query(
      `SELECT COALESCE(AVG(total_amount),0) AS avg_bill
       FROM orders
       WHERE status = 'paid' AND DATE(created_at) = ?`, [today]
    );

    // ยอดขาย 7 วัน (สำหรับกราฟ)
    const [weekly] = await pool.query(
      `SELECT DATE(created_at) AS day,
              COALESCE(SUM(total_amount),0) AS revenue
       FROM orders
       WHERE status = 'paid'
         AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       GROUP BY DATE(created_at)
       ORDER BY day ASC`
    );

    res.json({
      revenue:     Number(sales.revenue),
      order_count: sales.order_count,
      avg_bill:    Number(avgBill.avg_bill).toFixed(0),
      weekly,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Start Server ────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚀 RinczCafe API running → http://localhost:${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/api/health\n`);
});