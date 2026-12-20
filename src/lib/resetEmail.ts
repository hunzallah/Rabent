import { supabase } from '@/lib/supabase';

// Sends the reset link. The link brings people back to this site, where they choose a new password.
export async function sendResetEmail(email: string): Promise<string> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
  return error ? error.message : '';
}
