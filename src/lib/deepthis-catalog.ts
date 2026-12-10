export type ServiceMode = 'parcel' | 'dine_in' | 'bulk';

export interface DeepthiCategory {
  id: string;
  name: string;
  description?: string;
}

export interface DeepthiMenuItem {
  id: string;
  name: string;
  teluguTag?: string;
  image?: string;
  categoryId: string;
  price: number;
  foodType: 'veg' | 'non_veg';
  stockLeft?: number;
  isStar?: boolean;
  isAvailable: boolean;
}

export interface DeepthiCompletedBill {
  billNo: string;
  time: string;
  customerName: string;
  serviceMode: ServiceMode;
  tableOrToken: string;
  itemsCount: number;
  total: number;
  paymentMode: 'cash' | 'upi';
  itemsSummary: string;
  lineItems: Array<{
    itemId: string;
    name: string;
    quantity: number;
    price: number;
  }>;
}

export const STORAGE_KEYS = {
  CATEGORIES: 'deepthis_pulao_categories_v2',
  MENU_ITEMS: 'deepthis_pulao_menu_v2',
  SALES_HISTORY: 'deepthis_pulao_sales_v2',
  CHANNEL_NAME: 'deepthis_pulao_realtime_sync',
};

export const DEFAULT_DEEPTHI_CATEGORIES: DeepthiCategory[] = [
  { id: 'signature_pulaos', name: 'Signature Pulaos', description: 'Ghee & spice handi pulaos' },
  { id: 'family_handis', name: 'Family Handis', description: '4–6 pax clay pot packs' },
  { id: 'starters', name: 'Starters & Fry', description: 'Tawa roasts & crunchy appetizers' },
  { id: 'sides_drinks', name: 'Sides & Drinks', description: 'Raita, salan, chutneys & beverages' },
];

export const DEFAULT_DEEPTHI_MENU: DeepthiMenuItem[] = [
  {
    id: 'dp-1',
    name: 'Chicken Fry Piece Pulao',
    teluguTag: 'Signature Best-Seller',
    image: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=600&q=80',
    categoryId: 'signature_pulaos',
    price: 240,
    foodType: 'non_veg',
    isStar: true,
    isAvailable: true,
  },
  {
    id: 'dp-2',
    name: 'Natu Kodi Ghee Pulao',
    teluguTag: 'Country Chicken Roast',
    image: 'https://images.unsplash.com/photo-1633945274405-b6c8069047b0?auto=format&fit=crop&w=600&q=80',
    categoryId: 'signature_pulaos',
    price: 290,
    foodType: 'non_veg',
    isStar: true,
    isAvailable: true,
  },
  {
    id: 'dp-3',
    name: 'Mutton Kheema Pulao',
    teluguTag: 'Slow-Cooked Spice',
    image: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=600&q=80',
    categoryId: 'signature_pulaos',
    price: 330,
    foodType: 'non_veg',
    isStar: true,
    isAvailable: true,
  },
  {
    id: 'dp-4',
    name: 'Royyala (Prawns) Pulao',
    teluguTag: 'Coastal Masala',
    image: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=600&q=80',
    categoryId: 'signature_pulaos',
    price: 310,
    foodType: 'non_veg',
    isAvailable: true,
  },
  {
    id: 'dp-5',
    name: 'Paneer Cashew Pulao',
    teluguTag: 'Roasted Kaju & Paneer',
    image: 'https://images.unsplash.com/photo-1596797038530-2c107229654b?auto=format&fit=crop&w=600&q=80',
    categoryId: 'signature_pulaos',
    price: 220,
    foodType: 'veg',
    isAvailable: true,
  },
  {
    id: 'dp-6',
    name: 'Gutti Vankaya Pulao',
    teluguTag: 'Stuffed Brinjal Special',
    image: 'https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=600&q=80',
    categoryId: 'signature_pulaos',
    price: 200,
    foodType: 'veg',
    isAvailable: true,
  },
  {
    id: 'dp-7',
    name: 'Chicken Fry Family Handi (4 Pax)',
    teluguTag: 'Includes 4 Raita + Salan',
    image: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=600&q=80',
    categoryId: 'family_handis',
    price: 860,
    foodType: 'non_veg',
    isStar: true,
    isAvailable: true,
  },
  {
    id: 'dp-8',
    name: 'Natu Kodi Jumbo Handi (6 Pax)',
    teluguTag: 'Party Clay Pot Pack',
    image: 'https://images.unsplash.com/photo-1633945274405-b6c8069047b0?auto=format&fit=crop&w=600&q=80',
    categoryId: 'family_handis',
    price: 1290,
    foodType: 'non_veg',
    isAvailable: true,
  },
  {
    id: 'dp-9',
    name: 'Paneer & Mushroom Family Handi',
    teluguTag: '4 Pax Veg Feast',
    image: 'https://images.unsplash.com/photo-1596797038530-2c107229654b?auto=format&fit=crop&w=600&q=80',
    categoryId: 'family_handis',
    price: 780,
    foodType: 'veg',
    isAvailable: true,
  },
  {
    id: 'dp-10',
    name: 'Karivepaku Kodi Vepudu',
    teluguTag: 'Curry Leaf Chicken Fry',
    image: 'https://images.unsplash.com/photo-1606491956689-2ea866880c84?auto=format&fit=crop&w=600&q=80',
    categoryId: 'starters',
    price: 210,
    foodType: 'non_veg',
    isAvailable: true,
  },
  {
    id: 'dp-11',
    name: 'Apollo Fish Fry',
    teluguTag: 'Boneless Tawa Toss',
    image: 'https://images.unsplash.com/photo-1580476262798-bddd9c4b7369?auto=format&fit=crop&w=600&q=80',
    categoryId: 'starters',
    price: 260,
    foodType: 'non_veg',
    isAvailable: true,
  },
  {
    id: 'dp-12',
    name: 'Crispy Baby Corn Pepper',
    teluguTag: 'Crunchy Starter',
    image: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=600&q=80',
    categoryId: 'starters',
    price: 170,
    foodType: 'veg',
    isAvailable: true,
  },
  {
    id: 'dp-13',
    name: 'Extra Onion Raita Cup',
    image: 'https://images.unsplash.com/photo-1626776876729-bab4369a5a5a?auto=format&fit=crop&w=600&q=80',
    categoryId: 'sides_drinks',
    price: 25,
    foodType: 'veg',
    stockLeft: 14,
    isAvailable: true,
  },
  {
    id: 'dp-14',
    name: 'Mirchi Ka Salan (250ml)',
    image: 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=600&q=80',
    categoryId: 'sides_drinks',
    price: 40,
    foodType: 'veg',
    stockLeft: 19,
    isAvailable: true,
  },
  {
    id: 'dp-15',
    name: 'Gongura Pachadi Tub',
    image: 'https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=600&q=80',
    categoryId: 'sides_drinks',
    price: 35,
    foodType: 'veg',
    stockLeft: 9,
    isAvailable: true,
  },
  {
    id: 'dp-16',
    name: 'Thums Up / Sprite (250ml)',
    image: 'https://images.unsplash.com/photo-1581006852262-e4307cf6283a?auto=format&fit=crop&w=600&q=80',
    categoryId: 'sides_drinks',
    price: 25,
    foodType: 'veg',
    stockLeft: 7,
    isAvailable: true,
  },
];

export const DEFAULT_DEEPTHI_SALES: DeepthiCompletedBill[] = [
  {
    billNo: 'DP-104',
    time: '01:42 PM',
    customerName: 'Ramesh K.',
    serviceMode: 'parcel',
    tableOrToken: 'P-14',
    itemsCount: 3,
    total: 780,
    paymentMode: 'upi',
    itemsSummary: '2x Chicken Fry Piece Pulao, 1x Natu Kodi Ghee Pulao',
    lineItems: [
      { itemId: 'dp-1', name: 'Chicken Fry Piece Pulao', quantity: 2, price: 240 },
      { itemId: 'dp-2', name: 'Natu Kodi Ghee Pulao', quantity: 1, price: 290 },
    ],
  },
  {
    billNo: 'DP-103',
    time: '01:28 PM',
    customerName: 'Sneha & Family',
    serviceMode: 'dine_in',
    tableOrToken: 'T-03',
    itemsCount: 2,
    total: 1070,
    paymentMode: 'cash',
    itemsSummary: '1x Chicken Fry Family Handi (4 Pax), 1x Karivepaku Kodi Vepudu',
    lineItems: [
      { itemId: 'dp-7', name: 'Chicken Fry Family Handi (4 Pax)', quantity: 1, price: 860 },
      { itemId: 'dp-10', name: 'Karivepaku Kodi Vepudu', quantity: 1, price: 210 },
    ],
  },
  {
    billNo: 'DP-102',
    time: '01:11 PM',
    customerName: 'Walk-in',
    serviceMode: 'parcel',
    tableOrToken: 'P-13',
    itemsCount: 2,
    total: 450,
    paymentMode: 'upi',
    itemsSummary: '2x Paneer Cashew Pulao',
    lineItems: [
      { itemId: 'dp-5', name: 'Paneer Cashew Pulao', quantity: 2, price: 220 },
    ],
  },
];

export function broadcastDeepthiSync(reason: 'catalog' | 'sales') {
  if (typeof window === 'undefined') return;
  try {
    const channel = new BroadcastChannel(STORAGE_KEYS.CHANNEL_NAME);
    channel.postMessage({ reason, ts: Date.now() });
    channel.close();
  } catch {
    // Fallback handled by storage event
  }
}