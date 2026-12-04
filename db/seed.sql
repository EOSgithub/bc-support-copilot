-- Synthetic Business Central data for the fictional company CRONUS (schema "bc").
-- Only the tables and fields the eval tickets need, named after the BC fields in snake_case.
-- Simplification: inventory is a table per item and location (BC computes it from Item Ledger Entries).
-- The state below must match the db_fixture of every needs_db ticket (checked by tests/seed.test.ts).
-- Work date of the scenario: 2026-12-04.

DROP SCHEMA IF EXISTS bc CASCADE;
CREATE SCHEMA bc;
SET search_path = bc;

-- Dimensions ---------------------------------------------------------------
CREATE TABLE dimension_value (
  dimension_code text NOT NULL,
  code           text NOT NULL,
  name           text NOT NULL,
  blocked        boolean NOT NULL DEFAULT false,
  PRIMARY KEY (dimension_code, code)
);
INSERT INTO dimension_value VALUES
  ('AREA', '10', 'South', false),
  ('AREA', '20', 'Centre', false),
  ('AREA', '30', 'North-West (merged into 40 in 2025)', true),
  ('AREA', '40', 'North', false),
  ('AREA', '50', 'Islands', false);

-- Locations ----------------------------------------------------------------
CREATE TABLE location (
  code                        text PRIMARY KEY,
  name                        text NOT NULL,
  use_as_in_transit           boolean NOT NULL DEFAULT false,
  require_receive             boolean NOT NULL DEFAULT false,
  require_shipment            boolean NOT NULL DEFAULT false,
  require_put_away            boolean NOT NULL DEFAULT false,
  require_pick                boolean NOT NULL DEFAULT false,
  bin_mandatory               boolean NOT NULL DEFAULT false,
  directed_put_away_and_pick  boolean NOT NULL DEFAULT false,
  pick_according_to_fefo      boolean NOT NULL DEFAULT false
);
INSERT INTO location VALUES
  ('MAIN',       'Main warehouse (basic)',             false, false, false, false, false, false, false, false),
  ('WHITE',      'Central warehouse (advanced)',       false, true,  true,  true,  true,  true,  false, true),
  ('STORE1',     'Store Turin',                        false, false, false, false, false, false, false, false),
  ('RETURNS',    'Customer returns',                   false, false, false, false, false, false, false, false),
  ('IN-TRANSIT', 'Goods in transit between locations', true,  false, false, false, false, false, false, false);

-- Items --------------------------------------------------------------------
CREATE TABLE item_tracking_code (
  code                     text PRIMARY KEY,
  description              text NOT NULL,
  lot_specific_tracking    boolean NOT NULL,
  sn_specific_tracking     boolean NOT NULL,
  man_expir_date_entry_reqd boolean NOT NULL
);
INSERT INTO item_tracking_code VALUES
  ('LOTALL', 'Lot number on all inbound and outbound transactions', true, false, true),
  ('SNALL',  'Serial number on all transactions',                    false, true, false);

CREATE TABLE item (
  no                  text PRIMARY KEY,
  description         text NOT NULL,
  base_unit_of_measure text NOT NULL DEFAULT 'PCS',
  item_category_code  text,
  unit_price          numeric(12,2) NOT NULL,
  blocked             boolean NOT NULL DEFAULT false,
  sales_blocked       boolean NOT NULL DEFAULT false,
  purchasing_blocked  boolean NOT NULL DEFAULT false,
  -- '' (blank) | Fixed Reorder Qty. | Maximum Qty. | Order | Lot-for-Lot
  reordering_policy   text NOT NULL DEFAULT '',
  reorder_point       numeric(12,2) NOT NULL DEFAULT 0,
  reorder_quantity    numeric(12,2) NOT NULL DEFAULT 0,
  maximum_inventory   numeric(12,2) NOT NULL DEFAULT 0,
  item_tracking_code  text REFERENCES item_tracking_code(code),
  vendor_no           text,
  last_date_modified  date NOT NULL
);
INSERT INTO item VALUES
  ('1896-S', 'Standing desk 160x80',         'PCS', 'FURNITURE', 649.00, false, false, false, 'Lot-for-Lot', 0, 0, 0, NULL, '10000', '2026-03-10'),
  ('1900-S', 'Filing cabinet, 3 drawers',    'PCS', 'FURNITURE', 189.00, false, false, true,  '', 0, 0, 0, NULL, '10000', '2025-11-02'),
  ('1906-S', 'Organic coffee beans 1 kg',    'PCS', 'FOOD',       18.50, false, false, false, 'Fixed Reorder Qty.', 50, 200, 0, 'LOTALL', '40000', '2026-11-18'),
  ('1908-S', 'LED desk lamp',                'PCS', 'LIGHTING',   39.90, false, false, false, '', 20, 0, 0, NULL, '10000', '2024-10-14'),
  ('1920-S', 'Green tea, 100 bags',          'PCS', 'FOOD',        6.20, false, false, false, 'Maximum Qty.', 100, 0, 600, 'LOTALL', '40000', '2025-06-01'),
  ('1925-W', 'Conference chair, black',      'PCS', 'FURNITURE', 129.00, false, true,  false, 'Lot-for-Lot', 0, 0, 0, NULL, '30000', '2026-11-27'),
  ('1964-W', 'Ergonomic office chair',       'PCS', 'FURNITURE', 289.00, false, false, false, 'Lot-for-Lot', 0, 0, 0, NULL, '30000', '2026-09-22');

CREATE TABLE item_inventory (
  item_no       text NOT NULL REFERENCES item(no),
  location_code text NOT NULL REFERENCES location(code),
  quantity      numeric(12,2) NOT NULL,
  PRIMARY KEY (item_no, location_code)
);
INSERT INTO item_inventory VALUES
  ('1896-S', 'MAIN', 40), ('1896-S', 'STORE1', 3),
  ('1900-S', 'MAIN', 12),
  ('1906-S', 'WHITE', 140),
  ('1908-S', 'MAIN', 8),
  ('1920-S', 'WHITE', 320),
  ('1925-W', 'MAIN', 36), ('1925-W', 'WHITE', 10),
  ('1964-W', 'WHITE', 25);

-- Comment Line (table_name = 'Item' | 'Customer' | 'Vendor')
CREATE TABLE comment_line (
  table_name text NOT NULL,
  no         text NOT NULL,
  line_no    int  NOT NULL,
  date       date NOT NULL,
  comment    text NOT NULL,
  PRIMARY KEY (table_name, no, line_no)
);
INSERT INTO comment_line VALUES
  ('Item', '1925-W', 10000, '2026-11-27', 'QUALITY: Sales Blocked, lot complaint on armrests (case QC-118). Release expected after lab test, not before 2026-12-15.'),
  ('Item', '1906-S', 10000, '2026-11-18', 'Moved to category FOOD, item tracking code LOTALL (HD-25804).'),
  ('Item', '1900-S', 10000, '2025-11-02', 'Discontinued by vendor: Purchasing Blocked. Sell remaining stock.'),
  ('Vendor', '30000', 10000, '2026-11-30', 'Insolvency proceedings opened 2026-11-28. Legal informed.');

-- Customers ----------------------------------------------------------------
CREATE TABLE customer (
  no                  text PRIMARY KEY,
  name                text NOT NULL,
  city                text NOT NULL,
  -- '' (blank) | Ship | Invoice | All
  blocked             text NOT NULL DEFAULT '' CHECK (blocked IN ('', 'Ship', 'Invoice', 'All')),
  shipping_advice     text NOT NULL DEFAULT 'Partial' CHECK (shipping_advice IN ('Partial', 'Complete')),
  credit_limit_lcy    numeric(12,2) NOT NULL DEFAULT 0,
  payment_terms_code  text NOT NULL,
  location_code       text REFERENCES location(code),
  salesperson_code    text
);
INSERT INTO customer VALUES
  ('10000', 'Alpine Office Supplies', 'Aosta',   '',     'Partial',  50000, '30 DAYS', 'MAIN',  'GM'),
  ('20000', 'Brera Design Studio',    'Milan',   '',     'Complete', 30000, '30 DAYS', 'MAIN',  'LR'),
  ('30000', 'Costa Retail Group',     'Genoa',   'Ship', 'Partial',  20000, '14 DAYS', 'MAIN',  'GM'),
  ('40000', 'Dolomiti Hotels',        'Bolzano', '',     'Partial',  80000, '30 DAYS', 'WHITE', 'LR'),
  ('50000', 'Etna Food Market',       'Catania', '',     'Partial',  40000, '60 DAYS', 'WHITE', 'PS');

-- Default Dimension (table_name = 'Customer' | 'Vendor' | 'Item')
CREATE TABLE default_dimension (
  table_name           text NOT NULL,
  no                   text NOT NULL,
  dimension_code       text NOT NULL,
  dimension_value_code text NOT NULL,
  PRIMARY KEY (table_name, no, dimension_code),
  FOREIGN KEY (dimension_code, dimension_value_code) REFERENCES dimension_value(dimension_code, code)
);
INSERT INTO default_dimension VALUES
  ('Customer', '10000', 'AREA', '30'),
  ('Customer', '20000', 'AREA', '40'),
  ('Customer', '30000', 'AREA', '40'),
  ('Customer', '40000', 'AREA', '20'),
  ('Customer', '50000', 'AREA', '50');

-- Sales orders and shipments -----------------------------------------------
CREATE TABLE sales_header (
  document_type        text NOT NULL DEFAULT 'Order',
  no                   text PRIMARY KEY,
  sell_to_customer_no  text NOT NULL REFERENCES customer(no),
  order_date           date NOT NULL,
  status               text NOT NULL CHECK (status IN ('Open', 'Released')),
  location_code        text REFERENCES location(code),
  shipping_advice      text NOT NULL CHECK (shipping_advice IN ('Partial', 'Complete')),
  area_dimension_code  text  -- Shortcut Dimension AREA on the header
);
CREATE TABLE sales_line (
  document_no       text NOT NULL REFERENCES sales_header(no),
  line_no           int  NOT NULL,
  item_no           text NOT NULL REFERENCES item(no),
  location_code     text REFERENCES location(code),
  quantity          numeric(12,2) NOT NULL,
  qty_to_ship       numeric(12,2) NOT NULL,
  quantity_shipped  numeric(12,2) NOT NULL DEFAULT 0,
  unit_price        numeric(12,2) NOT NULL,
  PRIMARY KEY (document_no, line_no)
);
INSERT INTO sales_header VALUES
  ('Order', 'SO-1012', '20000', '2026-12-01', 'Open',     'MAIN',  'Complete', '40'),
  ('Order', 'SO-1015', '40000', '2026-12-02', 'Open',     'WHITE', 'Partial',  '20'),
  ('Order', 'SO-1018', '30000', '2026-12-03', 'Open',     'MAIN',  'Partial',  '40'),
  ('Order', 'SO-1020', '10000', '2026-12-02', 'Released', 'MAIN',  'Partial',  '30'),
  ('Order', 'SO-1021', '10000', '2026-12-03', 'Open',     'MAIN',  'Partial',  '30'),
  ('Order', 'SO-1022', '10000', '2026-12-04', 'Open',     'MAIN',  'Partial',  '30'),
  ('Order', 'SO-1023', '50000', '2026-12-04', 'Open',     'WHITE', 'Partial',  '50');
INSERT INTO sales_line VALUES
  ('SO-1012', 10000, '1896-S', 'MAIN',  100, 100, 0, 649.00),
  ('SO-1015', 10000, '1964-W', 'WHITE',  20,  20, 0, 289.00),
  ('SO-1018', 10000, '1908-S', 'MAIN',    5,   5, 0,  39.90),
  ('SO-1020', 10000, '1896-S', 'MAIN',    2,   2, 0, 649.00),
  ('SO-1021', 10000, '1908-S', 'MAIN',    4,   4, 0,  39.90),
  ('SO-1022', 10000, '1900-S', 'MAIN',    1,   1, 0, 189.00),
  ('SO-1023', 10000, '1906-S', 'WHITE',  30,  30, 0,  18.50);

CREATE TABLE sales_shipment_header (
  no                  text PRIMARY KEY,
  sell_to_customer_no text NOT NULL REFERENCES customer(no),
  order_no            text NOT NULL,
  posting_date        date NOT NULL,
  fully_invoiced      boolean NOT NULL
);
INSERT INTO sales_shipment_header VALUES
  ('SSH-2201', '30000', 'SO-0988', '2026-11-20', false),
  ('SSH-2207', '30000', 'SO-0995', '2026-11-26', false),
  ('SSH-2150', '10000', 'SO-0951', '2026-11-05', true);

-- Price lists (new sales pricing experience) ---------------------------------
CREATE TABLE price_list_header (
  code         text PRIMARY KEY,
  description  text NOT NULL,
  -- All Customers | Customer
  source_type  text NOT NULL,
  source_no    text,
  status       text NOT NULL CHECK (status IN ('Draft', 'Active', 'Inactive')),
  starting_date date,
  created_at   date NOT NULL
);
CREATE TABLE price_list_line (
  price_list_code  text NOT NULL REFERENCES price_list_header(code),
  line_no          int  NOT NULL,
  asset_no         text NOT NULL REFERENCES item(no),
  minimum_quantity numeric(12,2) NOT NULL DEFAULT 0,
  unit_price       numeric(12,2) NOT NULL,
  PRIMARY KEY (price_list_code, line_no)
);
INSERT INTO price_list_header VALUES
  ('PL-STD',   'Standard sales prices',        'All Customers', NULL,    'Active', '2023-05-15', '2023-05-15'),
  ('PL-20000', 'Brera Design Studio prices',   'Customer',      '20000', 'Active', '2024-02-01', '2024-01-25'),
  ('PL-50000', 'Etna Food Market prices',      'Customer',      '50000', 'Draft',  '2026-12-03', '2026-12-03');
INSERT INTO price_list_line VALUES
  ('PL-STD',   10000, '1896-S', 0, 649.00),
  ('PL-STD',   20000, '1906-S', 0,  18.50),
  ('PL-STD',   30000, '1964-W', 0, 289.00),
  ('PL-20000', 10000, '1896-S', 5, 599.00),
  ('PL-50000', 10000, '1906-S', 0,  15.90),
  ('PL-50000', 20000, '1920-S', 0,   5.40);

-- Vendors and open entries ----------------------------------------------------
CREATE TABLE vendor (
  no                 text PRIMARY KEY,
  name               text NOT NULL,
  city               text NOT NULL,
  -- '' (blank) | Payment | All   (there is no option that blocks only purchases)
  blocked            text NOT NULL DEFAULT '' CHECK (blocked IN ('', 'Payment', 'All')),
  payment_terms_code text NOT NULL
);
INSERT INTO vendor VALUES
  ('10000', 'Ufficio Forniture Srl',  'Turin',  '', '30 DAYS'),
  ('30000', 'Seduta Chairs SpA',      'Udine',  '', '60 DAYS'),
  ('40000', 'Bottega Alimentari Snc', 'Naples', '', '30 DAYS');

CREATE TABLE vendor_ledger_entry (
  entry_no         int  PRIMARY KEY,
  vendor_no        text NOT NULL REFERENCES vendor(no),
  document_type    text NOT NULL CHECK (document_type IN ('Invoice', 'Credit Memo', 'Payment')),
  document_no      text NOT NULL,
  posting_date     date NOT NULL,
  due_date         date NOT NULL,
  amount           numeric(12,2) NOT NULL,  -- negative for invoices, as in BC
  remaining_amount numeric(12,2) NOT NULL,
  open             boolean NOT NULL,
  on_hold          text NOT NULL DEFAULT '', -- e.g. DSP (dispute), LEG (legal)
  applies_to_id    text NOT NULL DEFAULT ''
);
INSERT INTO vendor_ledger_entry VALUES
  (1101, '30000', 'Invoice', 'PI-30-4471', '2026-10-15', '2026-12-14', -8420.00, -8420.00, true,  '',    ''),
  (1102, '30000', 'Invoice', 'PI-30-4502', '2026-11-05', '2027-01-04', -3150.00, -3150.00, true,  '',    ''),
  (1103, '30000', 'Invoice', 'PI-30-4390', '2026-08-20', '2026-10-19', -2200.00,        0, false, '',    ''),
  (1201, '40000', 'Invoice', 'PI-40-0917', '2026-10-28', '2026-11-27', -1260.00, -1260.00, true,  'DSP', ''),
  (1202, '40000', 'Invoice', 'PI-40-0931', '2026-11-12', '2026-12-12',  -980.00,  -980.00, true,  '',    ''),
  (1301, '10000', 'Invoice', 'PI-10-2210', '2026-11-20', '2026-12-20', -1540.00, -1540.00, true,  '',    '');

-- Descriptions shown to the model by list_tables / describe_table ----------------------
COMMENT ON TABLE dimension_value       IS 'Dimension values (e.g. AREA)';
COMMENT ON TABLE location              IS 'Locations and their warehouse handling setup';
COMMENT ON TABLE item_tracking_code    IS 'Item tracking codes (lot / serial number rules)';
COMMENT ON TABLE item                  IS 'Item cards: blocking toggles, planning parameters, item tracking';
COMMENT ON TABLE item_inventory        IS 'Current inventory per item and location';
COMMENT ON TABLE comment_line          IS 'Comments attached to item, customer or vendor cards';
COMMENT ON TABLE customer              IS 'Customer cards';
COMMENT ON TABLE default_dimension     IS 'Default dimensions of customers, vendors and items';
COMMENT ON TABLE sales_header          IS 'Open sales orders (header)';
COMMENT ON TABLE sales_line            IS 'Open sales order lines';
COMMENT ON TABLE sales_shipment_header IS 'Posted sales shipments';
COMMENT ON TABLE price_list_header     IS 'Sales price lists (new pricing experience)';
COMMENT ON TABLE price_list_line       IS 'Prices in a price list; asset_no is the item no.';
COMMENT ON TABLE vendor                IS 'Vendor cards';
COMMENT ON TABLE vendor_ledger_entry   IS 'Vendor ledger entries (invoices, payments). Amounts are negative for invoices';

COMMENT ON COLUMN customer.blocked            IS 'Options: '''' (not blocked) | Ship | Invoice | All';
COMMENT ON COLUMN customer.shipping_advice    IS 'Options: Partial | Complete';
COMMENT ON COLUMN vendor.blocked              IS 'Options: '''' (not blocked) | Payment | All';
COMMENT ON COLUMN item.blocked                IS 'Item card toggle Blocked';
COMMENT ON COLUMN item.sales_blocked          IS 'Item card toggle Sales Blocked';
COMMENT ON COLUMN item.purchasing_blocked     IS 'Item card toggle Purchasing Blocked';
COMMENT ON COLUMN item.reordering_policy      IS 'Options: '''' (blank) | Fixed Reorder Qty. | Maximum Qty. | Order | Lot-for-Lot';
COMMENT ON COLUMN item.item_tracking_code     IS 'References item_tracking_code.code';
COMMENT ON COLUMN sales_header.status         IS 'Options: Open | Released';
COMMENT ON COLUMN sales_header.area_dimension_code IS 'Value of dimension AREA on the order';
COMMENT ON COLUMN price_list_header.status    IS 'Options: Draft | Active | Inactive';
COMMENT ON COLUMN price_list_header.source_type IS 'Options: All Customers | Customer';
COMMENT ON COLUMN vendor_ledger_entry.on_hold IS 'On Hold code; '''' = not on hold';
COMMENT ON COLUMN comment_line.table_name     IS 'Options: Item | Customer | Vendor';
COMMENT ON COLUMN default_dimension.table_name IS 'Options: Customer | Vendor | Item';

-- Read-only roles, one per MCP server ---------------------------------------------
-- Least privilege: each server sees only its own data, so a bypass of the SQL guard in db-mcp
-- cannot reach the search index, and docs-mcp cannot read the company data.
--   copilot_db   (db-mcp, runs model-written SQL): SELECT on schema bc only
--   copilot_docs (docs-mcp, fixed parameterized queries): SELECT on public.chunks and index_meta only
-- Both: read-only transactions by default and a 3 s statement timeout.
DO $$
DECLARE r text;
BEGIN
  -- Older single role, replaced by the two below.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'copilot_ro') THEN
    EXECUTE 'DROP OWNED BY copilot_ro';
    EXECUTE 'DROP ROLE copilot_ro';
  END IF;
  FOREACH r IN ARRAY ARRAY['copilot_db', 'copilot_docs'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L', r, replace(r, '_', '-') || '-dev');
    END IF;
    EXECUTE format('ALTER ROLE %I SET default_transaction_read_only = on', r);
    EXECUTE format('ALTER ROLE %I SET statement_timeout = %L', r, '3s');
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA bc TO copilot_db;
GRANT SELECT ON ALL TABLES IN SCHEMA bc TO copilot_db;
-- The search index may not exist yet; db/schema.sql grants it again on every ingest.
DO $$
BEGIN
  IF to_regclass('public.chunks') IS NOT NULL THEN
    GRANT SELECT ON public.chunks, public.index_meta TO copilot_docs;
  END IF;
END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
