-- ==============================================================================
-- CyberHub Supabase Database Migration & Seed Script
-- Run this in your Supabase Project Dashboard -> SQL Editor -> Click 'Run'
-- ==============================================================================

-- 1. Enable UUID Extension (standard for Postgres)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Drop existing tables if re-initializing (Clean Slate)
DROP TABLE IF EXISTS ai_assessments CASCADE;
DROP TABLE IF EXISTS repair_requests CASCADE;
DROP TABLE IF EXISTS technician_profiles CASCADE;
DROP TABLE IF EXISTS spare_parts_catalog CASCADE;
DROP TABLE IF EXISTS global_settings CASCADE;
DROP VIEW IF EXISTS service_prices_matrix CASCADE;

-- ==============================================================================
-- TABLE 1: global_settings
-- System-wide diagnostic fees, labor rates, and surge multipliers
-- ==============================================================================
CREATE TABLE global_settings (
    id SERIAL PRIMARY KEY,
    diagnostic_fee NUMERIC(10, 2) NOT NULL DEFAULT 50.00,
    standard_labor_rate NUMERIC(10, 2) NOT NULL DEFAULT 65.00,
    emergency_multiplier NUMERIC(4, 2) NOT NULL DEFAULT 1.50,
    updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ==============================================================================
-- TABLE 2: spare_parts_catalog (Price Settings & Parts Matrix)
-- Inventory SKU items, supplier costs, markup percentage, and calculated retail
-- ==============================================================================
CREATE TABLE spare_parts_catalog (
    id BIGSERIAL PRIMARY KEY,
    sku VARCHAR(50) UNIQUE NOT NULL,
    part_name VARCHAR(255) NOT NULL,
    category VARCHAR(100) NOT NULL,
    supplier_cost NUMERIC(10, 2) NOT NULL,
    markup_percentage NUMERIC(5, 2) NOT NULL DEFAULT 40.00,
    final_price NUMERIC(10, 2) GENERATED ALWAYS AS (ROUND(supplier_cost * (1 + markup_percentage / 100), 2)) STORED,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Compatibility View for service_prices_matrix
CREATE OR REPLACE VIEW service_prices_matrix AS
SELECT
    id,
    sku AS part_sku,
    part_name,
    category,
    supplier_cost,
    markup_percentage,
    final_price,
    is_active,
    created_at
FROM spare_parts_catalog;

-- ==============================================================================
-- TABLE 3: repair_requests (Smart Orders & Dispatch Queue)
-- Customer service bookings, error codes, locations, estimates, and dispatch state
-- ==============================================================================
CREATE TABLE repair_requests (
    id BIGSERIAL PRIMARY KEY,
    booking_number VARCHAR(50) UNIQUE NOT NULL,
    customer_name VARCHAR(255) NOT NULL,
    appliance_name VARCHAR(255) NOT NULL,
    issue_description TEXT NOT NULL,
    city_zone VARCHAR(100) NOT NULL,
    ai_estimate NUMERIC(10, 2) NOT NULL DEFAULT 150.00,
    status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, dispatched, completed
    assigned_tech_code VARCHAR(50) DEFAULT 'Unassigned',
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ==============================================================================
-- TABLE 4: technician_profiles (Technician Roster)
-- Certified technician availability, coverage zones, specialties, and ratings
-- ==============================================================================
CREATE TABLE technician_profiles (
    id BIGSERIAL PRIMARY KEY,
    employee_code VARCHAR(50) UNIQUE NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    specialty VARCHAR(255) NOT NULL,
    zone VARCHAR(255) NOT NULL,
    phone_number VARCHAR(50),
    customer_comment TEXT,
    customer_comment_author VARCHAR(255),
    customer_comment_rating NUMERIC(3, 2) DEFAULT 5.0,
    certifications TEXT,
    avatar_url TEXT,
    email VARCHAR(255),
    password VARCHAR(255),
    average_rating NUMERIC(3, 2) NOT NULL DEFAULT 4.80,
    completed_jobs INTEGER NOT NULL DEFAULT 0,
    availability_status VARCHAR(50) NOT NULL DEFAULT 'available', -- available, busy, offline
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ==============================================================================
-- TABLE 5: ai_assessments (AI Diagnostics Engine Logs)
-- Predictive diagnostic fault classification and parts recommendations
-- ==============================================================================
CREATE TABLE ai_assessments (
    id BIGSERIAL PRIMARY KEY,
    appliance_model VARCHAR(255) NOT NULL,
    reported_symptoms TEXT NOT NULL,
    predicted_fault VARCHAR(255) NOT NULL,
    recommended_part_sku VARCHAR(50),
    confidence_score NUMERIC(5, 2) NOT NULL DEFAULT 90.00,
    estimated_cost NUMERIC(10, 2) NOT NULL DEFAULT 150.00,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- Allows frontend (anon key) and backend (service key) full read/write access
-- ==============================================================================
ALTER TABLE global_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE spare_parts_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE repair_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE technician_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_assessments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public all global_settings" ON global_settings FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all spare_parts_catalog" ON spare_parts_catalog FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all repair_requests" ON repair_requests FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all technician_profiles" ON technician_profiles FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow public all ai_assessments" ON ai_assessments FOR ALL USING (true) WITH CHECK (true);

-- ==============================================================================
-- SEED DATA: INSERT INITIAL SAMPLE VALUES
-- ==============================================================================

-- 1. Global Pricing
INSERT INTO global_settings (id, diagnostic_fee, standard_labor_rate, emergency_multiplier)
VALUES (1, 50.00, 65.00, 1.50)
ON CONFLICT (id) DO UPDATE SET
    diagnostic_fee = EXCLUDED.diagnostic_fee,
    standard_labor_rate = EXCLUDED.standard_labor_rate,
    emergency_multiplier = EXCLUDED.emergency_multiplier;

-- 2. Spare Parts Catalog
INSERT INTO spare_parts_catalog (sku, part_name, category, supplier_cost, markup_percentage, is_active)
VALUES
    ('PRT-001', 'R410A Refrigerant Gas (1kg)', 'Heating and Cooling', 35.00, 40.00, true),
    ('PRT-045', 'LG DirectDrive Drain Pump OEM', 'Laundry Equipment', 65.00, 45.00, true),
    ('PRT-092', 'Panasonic AC Thermistor Sensor', 'Heating and Cooling', 18.00, 100.00, true),
    ('PRT-108', 'Samsung Inverter Compressor Relay', 'Refrigeration & Freezing', 42.00, 50.00, true),
    ('PRT-115', 'Daikin Stepper Louver Motor', 'Heating and Cooling', 28.00, 60.00, true)
ON CONFLICT (sku) DO NOTHING;

-- 3. Repair Requests (Orders)
INSERT INTO repair_requests (booking_number, customer_name, appliance_name, issue_description, city_zone, ai_estimate, status, assigned_tech_code)
VALUES
    ('ORD-882', 'Sarah Lee', 'LG Washing Machine', 'Water not draining (Error OE)', 'Ampang Jaya', 145.00, 'pending', 'Unassigned'),
    ('ORD-883', 'Ahmad Faiz', 'Panasonic AC (1.5HP)', 'Not cooling, blinking timer light', 'Cheras', 220.00, 'dispatched', 'T-104 (hafiz)'),
    ('ORD-884', 'Jason Chong', 'Samsung Refrigerator', 'Freezer icing up, warm fridge', 'Setapak', 180.00, 'completed', 'T-092 (kenneth)'),
    ('ORD-885', 'Nurul Izzah', 'Daikin Inverter AC', 'Water leaking from indoor blower', 'Bukit Bintang', 130.00, 'pending', 'Unassigned'),
    ('ORD-886', 'Kelvin Tan', 'Hitachi Side-by-Side Fridge', 'Compressor humming loudly', 'Petaling Jaya', 260.00, 'pending', 'Unassigned')
ON CONFLICT (booking_number) DO NOTHING;

-- 4. Technician Profiles
INSERT INTO technician_profiles (employee_code, full_name, specialty, zone, phone_number, customer_comment, customer_comment_author, customer_comment_rating, certifications, avatar_url, average_rating, completed_jobs, availability_status)
VALUES
    ('TECH-01', 'Satou Kenji', 'Heating and Cooling (HVAC)', 'Kuala Lumpur (Cheras / Ampang / Bukit Bintang)', '+60 12-345 6789', 'Satou was prompt, professional, and diagnosed our inverter compressor error code within 20 minutes. Air conditioning blows ice cold!', 'Dato'' Michelle Tan (Bangsar)', 5.0, 'EPA Section 608 Universal, R-410A / R-32 Safety Cert, Panasonic Pro Master', 'https://images.unsplash.com/photo-1543965170-4c01a586684e?auto=format&fit=crop&w=300&q=80', 4.90, 142, 'available'),
    ('TECH-02', 'Elena Tan', 'Major Appliances (White Goods)', 'Selangor (Petaling Jaya / Subang Jaya / Sunway)', '+60 16-789 2345', 'Elena repaired our front-load LG washer drum balance and drain valve in one quick visit. Exceptionally skilled and neat work!', 'Ir. Raymond Lee (PJ)', 4.9, 'NASTeC Certified Master, Bosch / Thermador Master, LG Pro Servicer Certified', 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=300&q=80', 4.80, 98, 'available'),
    ('TECH-03', 'Ahmad Razak', 'Consumer Electronics (Brown Goods)', 'Penang (Georgetown / Bayan Lepas / Butterworth)', '+60 17-554 1122', 'Ahmad repaired our 65-inch OLED display power circuit board on the spot. Saved us thousands compared to buying a replacement panel.', 'Puan Hasnah (Georgetown)', 4.8, 'ISCET Certified Tech, Inverter Logic Board Specialist, Samsung Digital Master', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=300&q=80', 4.70, 76, 'busy'),
    ('TECH-04', 'Siti Nurhaliza', 'Refrigeration & Freezing', 'Johor (Johor Bahru / Iskandar Puteri / Skudai)', '+60 19-881 9900', 'Siti diagnosed the faulty bimetal defrost sensor on our Samsung twin-cooling fridge within minutes. Excellent service!', 'Mr. Kenneth Teo (Skudai)', 5.0, 'Samsung Digital Master, R-410A / R-32 Safety Cert, EPA Section 608 Universal', 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=300&q=80', 4.90, 164, 'available'),
    ('TECH-05', 'Kevin Wong', 'Small Appliances (Countertop & Portable)', 'Selangor (Shah Alam / Klang / Kota Kemuning)', '+60 11-2345 6780', 'Kevin resurrected our commercial espresso machine boiler module. Arrived on time with all necessary spare parts.', 'Barista Chloe (Shah Alam)', 4.9, 'ISCET Certified Tech, Electrical Safety Wireman A4, Inverter Logic Board Specialist', 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=300&q=80', 4.80, 115, 'available'),
    ('TECH-06', 'Rajan Pillai', 'Cooking Equipment & Ovens', 'Kuala Lumpur (Bangsar / Mont Kiara / Kepong)', '+60 13-908 7766', 'Rajan calibrated our built-in induction hob and replaced the faulty thermocouple safely. Highly recommended ST certified pro.', 'Puan Sri Jenny (Mont Kiara)', 4.7, 'Electrical Safety Wireman A4, Bosch / Thermador Master, NASTeC Certified Master', 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=300&q=80', 4.70, 89, 'busy'),
    ('TECH-07', 'Nurul Huda', 'Dishwashers & Ventilation', 'Perak (Ipoh / Taiping)', '+60 14-663 3221', 'Nurul cleared an E24 siphon error on our dishwasher and tested 3 complete cycles before departing. Five stars all the way!', 'Dr. Suresh Kumar (Ipoh)', 5.0, 'Bosch / Thermador Master, LG Pro Servicer Certified, Electrical Safety Wireman A4', 'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=300&q=80', 5.00, 130, 'available'),
    ('TECH-08', 'Steven Nair', 'Commercial & HVAC Systems', 'Melaka (Melaka Tengah / Ayer Keroh)', '+60 18-992 4433', 'Steven serviced our walk-in cold room compressor on short notice over the weekend. Prevented major stock spoilage.', 'Restoran Melaka Raya', 4.8, 'EPA Section 608 Universal, Inverter Logic Board Specialist, R-410A / R-32 Safety Cert', 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=300&q=80', 4.60, 104, 'available')
ON CONFLICT (employee_code) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    specialty = EXCLUDED.specialty,
    zone = EXCLUDED.zone,
    phone_number = EXCLUDED.phone_number,
    customer_comment = EXCLUDED.customer_comment,
    customer_comment_author = EXCLUDED.customer_comment_author,
    customer_comment_rating = EXCLUDED.customer_comment_rating,
    certifications = EXCLUDED.certifications,
    avatar_url = EXCLUDED.avatar_url,
    average_rating = EXCLUDED.average_rating,
    completed_jobs = EXCLUDED.completed_jobs,
    availability_status = EXCLUDED.availability_status;

-- 5. AI Diagnostics Logs
INSERT INTO ai_assessments (appliance_model, reported_symptoms, predicted_fault, recommended_part_sku, confidence_score, estimated_cost)
VALUES
    ('LG Front Load Washer', 'Loud grinding noise during spin cycle + OE error', 'Blocked Drain Pump / Worn Bearing', 'PRT-045', 94.00, 155.00),
    ('Panasonic 1.5HP Split AC', 'Outdoor compressor clicks off after 5 seconds', 'Faulty Thermistor / Capacitor', 'PRT-092', 89.00, 210.00),
    ('Samsung Twin Cooling Fridge', 'Ice buildup on evaporator fan cover', 'Defrost Heater & Relay Failure', 'PRT-108', 91.00, 185.00),
    ('Daikin 2.0HP Inverter AC', 'Louvers stuck midway + blinking green LED', 'Stepper Louver Motor Jam', 'PRT-115', 96.00, 140.00),
    ('Bosch Series 6 Dishwasher', 'E24 drainage fault code on display', 'Siphon Filter & Drain Hose Blockage', 'PRT-045', 92.00, 160.00);
