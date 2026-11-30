-- ==============================================================================
-- CyberHub Development Seed Data (Dev Environment Only)
-- Executed automatically by `supabase db reset` or `supabase start`.
-- ==============================================================================

-- 1. Strict Production Guardrail
DO $$
BEGIN
    IF current_setting('app.settings.environment', true) = 'production' THEN
        RAISE EXCEPTION 'CRITICAL: seed.sql execution is forbidden in production environment!';
    END IF;
END $$;

-- 2. Global Pricing Settings
INSERT INTO public.global_settings (id, diagnostic_fee, standard_labor_rate, emergency_multiplier)
VALUES (1, 50.00, 65.00, 1.50)
ON CONFLICT (id) DO UPDATE SET
    diagnostic_fee = EXCLUDED.diagnostic_fee,
    standard_labor_rate = EXCLUDED.standard_labor_rate,
    emergency_multiplier = EXCLUDED.emergency_multiplier;

-- 3. Spare Parts Catalog
INSERT INTO public.spare_parts_catalog (sku, part_name, category, supplier_cost, markup_percentage, is_active)
VALUES
    ('PRT-001', 'R410A Refrigerant Gas (1kg)', 'Heating and Cooling', 35.00, 40.00, true),
    ('PRT-045', 'LG DirectDrive Drain Pump OEM', 'Laundry Equipment', 65.00, 45.00, true),
    ('PRT-092', 'Panasonic AC Thermistor Sensor', 'Heating and Cooling', 18.00, 100.00, true),
    ('PRT-108', 'Samsung Inverter Compressor Relay', 'Refrigeration & Freezing', 42.00, 50.00, true),
    ('PRT-115', 'Daikin Stepper Louver Motor', 'Heating and Cooling', 28.00, 60.00, true)
ON CONFLICT (sku) DO NOTHING;

-- 4. Repair Requests (Orders)
INSERT INTO public.repair_requests (booking_number, customer_name, appliance_name, issue_description, city_zone, ai_estimate, status, assigned_tech_code)
VALUES
    ('ORD-882', 'Sarah Lee', 'LG Washing Machine', 'Water not draining (Error OE)', 'Ampang Jaya', 145.00, 'pending', 'Unassigned'),
    ('ORD-883', 'Ahmad Faiz', 'Panasonic AC (1.5HP)', 'Not cooling, blinking timer light', 'Cheras', 220.00, 'dispatched', 'T-104 (hafiz)'),
    ('ORD-884', 'Jason Chong', 'Samsung Refrigerator', 'Freezer icing up, warm fridge', 'Setapak', 180.00, 'completed', 'T-092 (kenneth)'),
    ('ORD-885', 'Nurul Izzah', 'Daikin Inverter AC', 'Water leaking from indoor blower', 'Bukit Bintang', 130.00, 'pending', 'Unassigned'),
    ('ORD-886', 'Kelvin Tan', 'Hitachi Side-by-Side Fridge', 'Compressor humming loudly', 'Petaling Jaya', 260.00, 'pending', 'Unassigned')
ON CONFLICT (booking_number) DO NOTHING;

-- 5. Technician Profiles
INSERT INTO public.technician_profiles (employee_code, full_name, specialty, zone, phone_number, customer_comment, customer_comment_author, customer_comment_rating, certifications, avatar_url, average_rating, completed_jobs, availability_status)
VALUES
    ('TECH-01', 'Satou Kenji', 'Heating and Cooling (HVAC)', 'Kuala Lumpur (Cheras / Ampang / Bukit Bintang)', '+60 12-345 6789', 'Satou was prompt, professional, and diagnosed our inverter compressor error code within 20 minutes.', 'Dato'' Michelle Tan (Bangsar)', 5.0, 'EPA Section 608 Universal, R-410A / R-32 Safety Cert, Panasonic Pro Master', 'https://images.unsplash.com/photo-1543965170-4c01a586684e?auto=format&fit=crop&w=300&q=80', 4.90, 142, 'available'),
    ('TECH-02', 'Elena Tan', 'Major Appliances (White Goods)', 'Selangor (Petaling Jaya / Subang Jaya / Sunway)', '+60 16-789 2345', 'Elena repaired our front-load LG washer drum balance and drain valve in one quick visit.', 'Ir. Raymond Lee (PJ)', 4.9, 'NASTeC Certified Master, Bosch / Thermador Master, LG Pro Servicer Certified', 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=300&q=80', 4.80, 98, 'available'),
    ('TECH-03', 'Ahmad Razak', 'Consumer Electronics (Brown Goods)', 'Penang (Georgetown / Bayan Lepas / Butterworth)', '+60 17-554 1122', 'Ahmad repaired our 65-inch OLED display power circuit board on the spot.', 'Puan Hasnah (Georgetown)', 4.8, 'ISCET Certified Tech, Inverter Logic Board Specialist, Samsung Digital Master', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=300&q=80', 4.70, 76, 'busy'),
    ('TECH-04', 'Siti Nurhaliza', 'Refrigeration & Freezing', 'Johor (Johor Bahru / Iskandar Puteri / Skudai)', '+60 19-881 9900', 'Siti diagnosed the faulty bimetal defrost sensor on our Samsung twin-cooling fridge within minutes.', 'Mr. Kenneth Teo (Skudai)', 5.0, 'Samsung Digital Master, R-410A / R-32 Safety Cert, EPA Section 608 Universal', 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=300&q=80', 4.90, 164, 'available')
ON CONFLICT (employee_code) DO NOTHING;
