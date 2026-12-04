import { findDay, shownFor } from './calendar';

/**
 * Festival greeting cards: each festival on our calendar with a warm line (and its Tamil name, shown only on Tamil cards).
 * Only festivals the member's traditions keep (Theme → Traditions); days for the ancestors (the Amavasais) get no card.
 */
export interface Greeting { festival: string; ta: string; line: string; icon: string }
const G: Record<string, [string, string]> = {
  'Deepavali': ['தீபாவளி', 'Wishing you a bright and joyful Deepavali.'],
  'Karthigai Deepam': ['கார்த்திகை தீபம்', 'May the light of every lamp fill your home with peace.'],
  'Bhogi': ['போகி', 'Out with the old, in with the new. Happy Bhogi.'],
  'Thai Pongal': ['தைப் பொங்கல்', 'Pongalo Pongal! Wishing you a sweet and plentiful year.'],
  'Mattu Pongal': ['மாட்டுப் பொங்கல்', 'Happy Mattu Pongal, with thanks for everything that feeds us.'],
  'Tamil New Year': ['தமிழ்ப் புத்தாண்டு', 'Puthandu vazhthukkal! A happy and prosperous new year.'],
  'Vishu': ['விஷு', 'Vishu ashamsakal! May the year ahead be golden.'],
  'Onam': ['ஓணம்', 'Onashamsakal! Happy Onam to the whole family.'],
  'Vinayaka Chaturthi': ['விநாயகர் சதுர்த்தி', 'May Ganesha clear every obstacle in your way.'],
  'Krishna Jayanthi': ['கிருஷ்ண ஜெயந்தி', 'May little Krishna’s footsteps bring joy to your home.'],
  'Navaratri begins': ['நவராத்திரி', 'Nine nights of kolu, music and blessings. Happy Navaratri.'],
  'Saraswati Pooja': ['சரஸ்வதி பூஜை', 'May Saraswati bless you with learning and wisdom.'],
  'Vijayadasami': ['விஜயதசமி', 'May every new beginning today bring success.'],
  'Varalakshmi Vratam': ['வரலட்சுமி விரதம்', 'May Varalakshmi fill your home with plenty.'],
  'Maha Shivaratri': ['மகா சிவராத்திரி', 'Om Namah Shivaya. Wishing you a blessed Shivaratri.'],
  'Sri Rama Navami': ['ஸ்ரீ ராம நவமி', 'May Sri Rama’s blessings be with you always.'],
  'Vaikunta Ekadasi': ['வைகுண்ட ஏகாதசி', 'May the gates of Vaikuntam open for you.'],
  'Arudra Darshanam': ['ஆருத்ரா தரிசனம்', 'May Nataraja’s dance bring rhythm and joy to your life.'],
  'Thai Poosam': ['தைப்பூசம்', 'Vetrivel Muruganukku Arogara! A blessed Thai Poosam.'],
  'Panguni Uthiram': ['பங்குனி உத்திரம்', 'Wishing you a blessed Panguni Uthiram.'],
  'Masi Magam': ['மாசி மகம்', 'Wishing you a blessed Masi Magam.'],
  'Chitra Pournami': ['சித்ரா பௌர்ணமி', 'May the full moon bring you light and calm.'],
  'Aadi Perukku': ['ஆடிப் பெருக்கு', 'May your life flow full, like the Kaveri in Aadi.'],
  'Avani Avittam': ['ஆவணி அவிட்டம்', 'Wishing you a blessed Avani Avittam.'],
  'Gayatri Japam': ['காயத்ரி ஜபம்', 'Wishing you a blessed Gayatri Japam.'],
  'Karadaiyan Nombu': ['காரடையான் நோன்பு', 'Wishing every couple a long and happy life together.'],
  'Diwali': ['', 'Wishing you a bright and joyful Diwali.'],
  'Holi': ['', 'May your life be as bright as the colours of Holi.'],
  'Raksha Bandhan': ['', 'Happy Raksha Bandhan, to every brother and sister in the family.'],
  'Janmashtami': ['', 'May little Krishna’s footsteps bring joy to your home.'],
  'Ganesh Chaturthi': ['', 'Ganpati Bappa Morya! May Ganesha clear every obstacle in your way.'],
  'Durga Puja': ['', 'Shubho Pujo! May Maa Durga bless the whole family.'],
  'Dussehra': ['', 'May goodness win in every part of your life. Happy Dussehra.'],
  'Makar Sankranti': ['', 'Wishing you a sweet and happy Sankranti.'],
  'Baisakhi': ['', 'Happy Baisakhi! A year of plenty to the whole family.'],
  'Lohri': ['', 'Happy Lohri, round the fire with the ones you love.'],
  'Ugadi': ['', 'Ugadi shubhakankshalu! A happy new year.'],
  'Gudi Padwa': ['', 'Wishing you a happy and prosperous Gudi Padwa.'],
  'Eid al-Fitr': ['', 'Eid Mubarak to the whole family.'],
  'Eid al-Adha': ['', 'Eid Mubarak. May your sacrifices be accepted and your home blessed.'],
  'Christmas': ['', 'A merry Christmas and a happy new year to the whole family.'],
  'Easter': ['', 'Wishing you the joy and hope of Easter.'],
};
const NO_CARD = /amavasai/i;

/** The greeting for a festival on our calendar, or null for days without a card. */
export function greetingFor(festival: string, icon = '🪔'): Greeting | null {
  if (NO_CARD.test(festival) || /amavasya|ekadashi|ekadasi$|pradosh|purnima$/i.test(festival) && !G[festival]) return null;
  const g = G[festival];
  return g ? { festival: festival.replace(/ begins$/, ''), ta: g[0], line: g[1], icon }
    : { festival, ta: '', line: `Wishing you a blessed ${festival}.`, icon };
}

/** Festivals with a card on a day (YYYY-MM-DD), for these festival groups (all when not given). */
export function greetingsOn(key: string, groups?: readonly string[]): Greeting[] {
  return (findDay(key)?.events || []).filter((e) => e.kind === 'festival' && (!groups || shownFor(e, groups)))
    .map((e) => greetingFor(e.title, e.icon)).filter((g): g is Greeting => !!g);
}

/** Today's festival if there is one, else tomorrow's (so a card can go out the evening before). */
export function nextGreeting(todayKey: string, groups?: readonly string[]): { key: string; when: 'today' | 'tomorrow'; g: Greeting } | null {
  const t = greetingsOn(todayKey, groups)[0];
  if (t) return { key: todayKey, when: 'today', g: t };
  const tm = new Date(Date.parse(todayKey + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  const n = greetingsOn(tm, groups)[0];
  return n ? { key: tm, when: 'tomorrow', g: n } : null;
}
