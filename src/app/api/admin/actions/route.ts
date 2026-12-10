import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/auth';
import { safeImageUrl } from '@/lib/format';
import { getSupabaseAdmin } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const idValue = z.union([z.string().min(1), z.number().int().positive()]);

const adminActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('cancel_order_item'),
    order_item_id: idValue,
    session_id: z.string().uuid(),
  }),
  z.object({
    action: z.literal('update_item_qty'),
    order_item_id: idValue,
    session_id: z.string().uuid(),
    quantity: z.number().int().min(1).max(100),
  }),
  z.object({
    action: z.literal('reset_floor_tables'),
  }),
  z.object({
    action: z.literal('add_table'),
    table_number: z.number().int().min(1).max(500),
    capacity: z.number().int().min(1).max(50),
    table_name: z.string().trim().min(1).max(80),
  }),
  z.object({
    action: z.literal('update_table_name'),
    table_number: z.number().int().min(1).max(500),
    table_name: z.string().trim().min(1).max(80),
  }),
  z.object({
    action: z.literal('delete_table'),
    table_number: z.number().int().min(1).max(500),
  }),
  z.object({
    action: z.literal('save_category'),
    id: idValue.optional().nullable(),
    name: z.string().trim().min(1).max(80),
    category_type: z.string().trim().min(1).max(40),
    sort_order: z.number().int().min(0).max(10000).optional(),
  }),
  z.object({
    action: z.literal('delete_category'),
    id: idValue,
  }),
  z.object({
    action: z.literal('save_addon'),
    id: idValue.optional().nullable(),
    name: z.string().trim().min(1).max(120),
    price: z.number().finite().min(0).max(100000),
    category: z.string().trim().min(1).max(40),
    is_available: z.boolean(),
  }),
  z.object({
    action: z.literal('toggle_addon'),
    id: idValue,
    is_available: z.boolean(),
  }),
  z.object({
    action: z.literal('delete_addon'),
    id: idValue,
  }),
  z.object({
    action: z.literal('toggle_stock'),
    id: idValue,
    is_available: z.boolean(),
  }),
  z.object({
    action: z.literal('save_item'),
    id: idValue.optional().nullable(),
    payload: z.object({
      name: z.string().trim().min(1).max(160),
      name_en: z.string().trim().min(1).max(160),
      price: z.number().finite().positive().max(1000000),
      description_en: z.string().max(500).optional().default(''),
      description: z.string().max(500).optional().default(''),
      category_id: z.union([z.string().min(1), z.number().int().positive()]),
      food_type: z.enum(['veg', 'non-veg', 'egg']).default('veg'),
      image_url: z.string().max(2048).optional().default(''),
      is_available: z.boolean().default(true),
      has_addons: z.boolean().default(false),
      addon_ids: z.array(z.union([z.string(), z.number()])).max(50).default([]),
      suggested_item_ids: z.array(z.union([z.string(), z.number()])).max(50).default([]),
      is_retail_item: z.boolean().default(false),
      weight_variants: z
        .array(
          z.object({
            size: z.string().trim().min(1).max(40),
            price: z.number().finite().positive().max(1000000),
          }),
        )
        .max(20)
        .default([]),
    }),
  }),
  z.object({
    action: z.literal('delete_item'),
    id: idValue,
  }),
  z.object({
    action: z.literal('save_combo'),
    id: idValue.optional().nullable(),
    payload: z.object({
      name: z.string().trim().min(1).max(160),
      name_en: z.string().trim().min(1).max(160),
      price: z.number().finite().positive().max(1000000),
      original_price: z.number().finite().min(0).max(1000000),
      description: z.string().max(500),
      food_type: z.enum(['veg', 'non-veg', 'egg']).default('veg'),
      image_url: z.string().max(2048).optional().default(''),
      is_available: z.boolean().default(true),
    }),
  }),
  z.object({
    action: z.literal('delete_combo'),
    id: idValue,
  }),
  z.object({
    action: z.literal('save_banner'),
    id: idValue.optional().nullable(),
    title: z.string().trim().min(1).max(160),
    image_url: z.string().trim().min(1).max(2048),
  }),
  z.object({
    action: z.literal('delete_banner'),
    id: idValue,
  }),
  z.object({
    action: z.literal('save_counter_item'),
    category: z.enum(['vamc', 'ice_cream', 'df']),
    id: idValue.optional().nullable(),
    name: z.string().trim().min(1).max(160),
    price: z.number().finite().positive().max(1000000),
  }),
  z.object({
    action: z.literal('delete_counter_item'),
    category: z.enum(['vamc', 'ice_cream', 'df']),
    id: idValue,
  }),
  z.object({
    action: z.literal('add_bulk_stock'),
    kind: z.enum(['ice_cream', 'df']),
    item_id: idValue,
    quantity: z.number().int().min(1).max(100000),
    total_investment: z.number().finite().min(0).max(100000000),
  }),
  z.object({
    action: z.literal('save_settings'),
    restaurant_name: z.string().trim().min(1).max(120),
    tagline: z.string().trim().max(240),
  }),
]);

function rpcFailure(error: { code?: string }) {
  const missing = error.code === 'PGRST202' || error.code === '42883';
  return NextResponse.json({
    error: missing ? 'Transactional session migration is not installed.' : 'Transactional order update failed.',
    code: missing ? 'SESSION_TRANSACTION_MIGRATION_REQUIRED' : 'SESSION_TRANSACTION_FAILED',
  }, { status: missing ? 503 : 500 });
}

function rpcResultResponse(data: unknown) {
  const result = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (result.success === true) return result;
  const code = String(result.code || 'mutation_failed');
  const status = code === 'not_found' || code === 'item_not_found' ? 404 : code === 'session_not_open' || code === 'item_not_editable' ? 409 : 400;
  return NextResponse.json({ error: code, code }, { status });
}

export async function POST(request: NextRequest) {
  const auth = await requireRole(request, ['admin']);
  if (auth.ok === false) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = adminActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid admin action payload.', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const supabaseAdmin = getSupabaseAdmin();
  const input = parsed.data;

  try {
    switch (input.action) {
      case 'cancel_order_item': {
        const { data, error } = await supabaseAdmin.rpc('mutate_session_order_item_atomic', {
          p_session_id: input.session_id, p_order_item_id: String(input.order_item_id), p_action: 'cancel_item', p_quantity: null,
        });
        if (error) return rpcFailure(error);
        const result = rpcResultResponse(data);
        if (result instanceof NextResponse) return result;
        return NextResponse.json({ success: true, total: result.total });
      }
      case 'update_item_qty': {
        const { data, error } = await supabaseAdmin.rpc('mutate_session_order_item_atomic', {
          p_session_id: input.session_id, p_order_item_id: String(input.order_item_id), p_action: 'modify_quantity', p_quantity: input.quantity,
        });
        if (error) return rpcFailure(error);
        const result = rpcResultResponse(data);
        if (result instanceof NextResponse) return result;
        return NextResponse.json({ success: true, total: result.total });
      }
      case 'reset_floor_tables': {
        const { error } = await supabaseAdmin
          .from('restaurant_tables')
          .update({ status: 'available', waiter_called: false })
          .gte('table_number', 0);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'add_table': {
        const { error } = await supabaseAdmin.from('restaurant_tables').insert({
          table_number: input.table_number,
          capacity: input.capacity,
          status: 'available',
          table_name: input.table_name,
        });
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'update_table_name': {
        const { error } = await supabaseAdmin
          .from('restaurant_tables')
          .update({ table_name: input.table_name })
          .eq('table_number', input.table_number);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'delete_table': {
        const { error } = await supabaseAdmin
          .from('restaurant_tables')
          .delete()
          .eq('table_number', input.table_number);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'save_category': {
        if (input.id) {
          const { error } = await supabaseAdmin
            .from('categories')
            .update({
              name: input.name,
              name_en: input.name,
              category_type: input.category_type,
            })
            .eq('id', input.id);
          if (error) throw error;
        } else {
          const { error } = await supabaseAdmin.from('categories').insert({
            name: input.name,
            name_en: input.name,
            sort_order: input.sort_order ?? 1,
            category_type: input.category_type,
          });
          if (error) throw error;
        }
        return NextResponse.json({ success: true });
      }
      case 'delete_category': {
        const { error } = await supabaseAdmin
          .from('categories')
          .delete()
          .eq('id', input.id);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'save_addon': {
        const payload = {
          name: input.name,
          price: input.price,
          category: input.category,
          is_available: input.is_available,
        };
        if (input.id) {
          const { error } = await supabaseAdmin
            .from('menu_addons')
            .update(payload)
            .eq('id', input.id);
          if (error) throw error;
        } else {
          const { error } = await supabaseAdmin.from('menu_addons').insert(payload);
          if (error) throw error;
        }
        return NextResponse.json({ success: true });
      }
      case 'toggle_addon': {
        const { error } = await supabaseAdmin
          .from('menu_addons')
          .update({ is_available: input.is_available })
          .eq('id', input.id);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'delete_addon': {
        const { error } = await supabaseAdmin
          .from('menu_addons')
          .delete()
          .eq('id', input.id);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'toggle_stock': {
        const { error } = await supabaseAdmin
          .from('menu_items')
          .update({ is_available: input.is_available })
          .eq('id', input.id);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'save_item': {
        const rawUrl = input.payload.image_url?.trim() || '';
        const cleanUrl = rawUrl ? safeImageUrl(rawUrl, '') : '';
        if (rawUrl && !cleanUrl) {
          return NextResponse.json({ error: 'Invalid image URL.' }, { status: 400 });
        }
        const payload = { ...input.payload, image_url: cleanUrl };
        if (input.id) {
          const { error } = await supabaseAdmin
            .from('menu_items')
            .update(payload)
            .eq('id', input.id);
          if (error) throw error;
        } else {
          const { error } = await supabaseAdmin
            .from('menu_items')
            .insert(payload);
          if (error) throw error;
        }
        return NextResponse.json({ success: true });
      }
      case 'delete_item': {
        const { error } = await supabaseAdmin
          .from('menu_items')
          .delete()
          .eq('id', input.id);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'save_combo': {
        const rawUrl = input.payload.image_url?.trim() || '';
        const cleanUrl = rawUrl ? safeImageUrl(rawUrl, '') : '';
        if (rawUrl && !cleanUrl) {
          return NextResponse.json({ error: 'Invalid image URL.' }, { status: 400 });
        }
        const payload = { ...input.payload, image_url: cleanUrl };
        if (input.id) {
          const { error } = await supabaseAdmin
            .from('combos')
            .update(payload)
            .eq('id', input.id);
          if (error) throw error;
        } else {
          const { error } = await supabaseAdmin.from('combos').insert(payload);
          if (error) throw error;
        }
        return NextResponse.json({ success: true });
      }
      case 'delete_combo': {
        const { error } = await supabaseAdmin
          .from('combos')
          .delete()
          .eq('id', input.id);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'save_banner': {
        const cleanUrl = safeImageUrl(input.image_url, '');
        if (!cleanUrl) {
          return NextResponse.json({ error: 'Invalid image URL.' }, { status: 400 });
        }
        const payload = {
          title: input.title,
          image_url: cleanUrl,
          is_active: true,
        };
        if (input.id) {
          const { error } = await supabaseAdmin
            .from('promo_banners')
            .update(payload)
            .eq('id', input.id);
          if (error) throw error;
        } else {
          const { error } = await supabaseAdmin
            .from('promo_banners')
            .insert(payload);
          if (error) throw error;
        }
        return NextResponse.json({ success: true });
      }
      case 'delete_banner': {
        const { error } = await supabaseAdmin
          .from('promo_banners')
          .delete()
          .eq('id', input.id);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'save_counter_item': {
        if (input.category === 'vamc') {
          if (input.id) {
            const { error } = await supabaseAdmin
              .from('vamc_menu_items')
              .update({ name: input.name, price: input.price })
              .eq('id', input.id);
            if (error) throw error;
          } else {
            const { error } = await supabaseAdmin
              .from('vamc_menu_items')
              .insert({ name: input.name, price: input.price });
            if (error) throw error;
          }
        } else {
          const targetTable =
            input.category === 'ice_cream'
              ? 'ice_cream_menu_items'
              : 'df_menu_items';
          if (input.id) {
            const { error } = await supabaseAdmin
              .from(targetTable)
              .update({ name: input.name, selling_price: input.price })
              .eq('id', input.id);
            if (error) throw error;
          } else {
            const { error } = await supabaseAdmin.from(targetTable).insert({
              name: input.name,
              selling_price: input.price,
              stock_quantity: 0,
            });
            if (error) throw error;
          }
        }
        return NextResponse.json({ success: true });
      }
      case 'delete_counter_item': {
        const targetTable =
          input.category === 'vamc'
            ? 'vamc_menu_items'
            : input.category === 'ice_cream'
              ? 'ice_cream_menu_items'
              : 'df_menu_items';
        const { error } = await supabaseAdmin
          .from(targetTable)
          .delete()
          .eq('id', input.id);
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
      case 'add_bulk_stock': {
        const pTable =
          input.kind === 'ice_cream' ? 'ice_cream_purchases' : 'df_purchases';
        const mTable =
          input.kind === 'ice_cream' ? 'ice_cream_menu_items' : 'df_menu_items';
        const { error: pErr } = await supabaseAdmin.from(pTable).insert({
          item_id: input.item_id,
          quantity_added: input.quantity,
          total_investment: input.total_investment,
        });
        if (pErr) throw pErr;
        const { error: sErr } = await supabaseAdmin.rpc('adjust_inventory_stock', {
          p_table_name: mTable,
          p_item_id: input.item_id,
          p_delta: input.quantity,
        });
        if (sErr) throw sErr;
        return NextResponse.json({ success: true });
      }
      case 'save_settings': {
        const { error } = await supabaseAdmin.from('restaurant_settings').upsert({
          id: 1,
          restaurant_name: input.restaurant_name,
          tagline: input.tagline,
        });
        if (error) throw error;
        return NextResponse.json({ success: true });
      }
    }
  } catch (err) {
    console.error('[admin/actions] error:', err);
    return NextResponse.json({ error: 'Database action failed.' }, { status: 500 });
  }
}
