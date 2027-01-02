require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

// Supabase configuration
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  console.warn('⚠️  Warning: Missing Supabase environment variables. Dashboard features requiring database access will be limited.');
  console.warn('   Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your environment.');
  module.exports = null;
} else {
  // Create Supabase client with service role key (for full database access)
  // q586 — a REST call that is slow (>= 2 s) or throws leaves a db.call.* record in Axiom,
  // by table only. Lazy require: the sink must not load before this module finishes.
  const { timedFetch } = require('../lib/slow-call-log');
  const emit = (event, data) => require('../services/telemetry.service').logEvent(event, data);
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    },
    global: { fetch: timedFetch((...args) => fetch(...args), { emit }) },
  });

  module.exports = supabase;
}
