const { PrismaClient } = require('@prisma/client');
const path = require('node:path');

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DATABASE_URL || 'file:./database.sqlite',
    },
  },
});

/**
 * מיפוי שמות הקבצים המדויקים מתוך ה-ZIP אל ה-Taamim במסד הנתונים:
 * כל טעם מקבל:
 * 1. symbol_image_url: תמונת סמל הטעם (נקייה ללא אותיות)
 * 2. word_image_url: תמונת מילת הטעם המלאה עם הניקוד וסמל הטעם
 */
const imageMappings = [
  {
    ids: ['seed-taam-zarqa'],
    symbol: '01_zarka_symbol_HD.png',
    word: '01_zarka_word_HD.png',
  },
  {
    ids: ['seed-taam-maqaf-shofar-holekh'],
    symbol: '02_shofar_holech_symbol_HD.png',
    word: '02_shofar_holech_word_HD.png',
  },
  {
    ids: ['seed-taam-segolta'],
    symbol: '03_segolta_symbol_HD.png',
    word: '03_segolta_word_HD.png',
  },
  {
    ids: ['seed-taam-pazer-gadol'],
    symbol: '04_pazer_gadol_symbol_HD.png',
    word: '04_pazer_gadol_word_HD.png',
  },
  {
    ids: ['seed-taam-talsha'],
    symbol: '05_talsha_symbol_HD.png',
    word: '05_talsha_word_HD.png',
  },
  {
    ids: ['seed-taam-azla-gerish'],
    symbol: '08_gerish_symbol_HD.png',
    word: '08_gerish_word_HD.png',
  },
  {
    ids: ['seed-taam-paseq'],
    symbol: '09_pasek_symbol_HD.png',
    word: '09_pasek_word_HD.png',
  },
  {
    ids: ['seed-taam-revia'],
    symbol: '10_revia_symbol_HD.png',
    word: '10_revia_word_HD.png',
  },
  {
    ids: ['seed-taam-qadma-mahpakh'],
    symbol: '11_kadma_symbol_HD.png',
    word: '11_kadma_word_HD.png',
  },
  {
    ids: ['seed-taam-pashta'],
    symbol: '13_pashta_symbol_HD.png',
    word: '13_pashta_word_HD.png',
  },
  {
    ids: ['seed-taam-trei-qadmin'],
    symbol: '14_trei_kadmin_symbol_HD.png',
    word: '14_trei_kadmin_word_HD.png',
  },
  {
    ids: ['seed-taam-zaqef-qaton'],
    symbol: '15_zakef_katan_symbol_HD.png',
    word: '15_zakef_katan_word_HD.png',
  },
  {
    ids: ['seed-taam-zaqef-gadol'],
    symbol: '16_zakef_gadol_symbol_HD.png',
    word: '16_zakef_gadol_word_HD.png',
  },
  {
    ids: ['seed-taam-shalshelet'],
    symbol: '25_shalshelet_symbol_HD.png',
    word: '25_shalshelet_word_HD.png',
  },
  {
    ids: ['seed-taam-shnei-gerishin'],
    symbol: '17_shnei_gerishin_symbol_HD.png',
    word: '17_shnei_gerishin_word_HD.png',
  },
  {
    ids: ['seed-taam-trei-taamei'],
    symbol: '21_trei_taamei_symbol_HD.png',
    word: '21_trei_taamei_word_HD.png',
  },
  {
    ids: ['seed-taam-darga-tevir'],
    symbol: '20_tevir_symbol_HD.png',
    word: '20_tevir_word_HD.png',
  },
  {
    ids: ['seed-taam-maarikh-tarha-etnah'],
    symbol: '24_atnach_symbol_HD.png',
    word: '24_atnach_word_HD.png',
  },
  {
    ids: ['seed-taam-yetiv'],
    symbol: '18_yetiv_symbol_HD.png',
    word: '18_yetiv_word_HD.png',
  },
  {
    ids: ['seed-taam-maarikh-tarha-sof-pasuq', 'seed-taam-sof-pasuk'],
    symbol: '28_sof_pasuk_symbol_HD.png',
    word: '28_sof_pasuk_word_HD.png',
  },
  {
    ids: ['seed-taam-yareah-ben-yomo'],
    symbol: '29_yerach_ben_yomo_symbol_HD.png',
    word: '29_yerach_ben_yomo_word_HD.png',
  },
  {
    ids: ['seed-taam-qarnei-farah'],
    symbol: '30_karnei_para_symbol_HD.png',
    word: '30_karnei_para_word_HD.png',
  },
  {
    ids: ['seed-taam-tarsa'],
    symbol: '07_azla_symbol_HD.png',
    word: '07_azla_word_HD.png',
  },
  {
    ids: ['seed-taam-maarich'],
    symbol: '22_maarich_1_symbol_HD.png',
    word: '22_maarich_1_word_HD.png',
  },
  {
    ids: ['seed-taam-tarha'],
    symbol: '23_tarcha_1_symbol_HD.png',
    word: '23_tarcha_1_word_HD.png',
  },
  {
    ids: ['seed-taam-atnah'],
    symbol: '24_atnach_symbol_HD.png',
    word: '24_atnach_word_HD.png',
  },
];

async function main() {
  console.log('🔄 מחבר את תמונות ה-HD לטעמים במסד הנתונים...');

  let updatedCount = 0;
  for (const mapping of imageMappings) {
    const symbolImageUrl = `/taamim/images/symbol/${mapping.symbol}`;
    const wordImageUrl = `/taamim/images/word/${mapping.word}`;

    for (const taamId of mapping.ids) {
      const exists = await prisma.taam.findUnique({ where: { id: taamId } });
      if (exists) {
        await prisma.taam.update({
          where: { id: taamId },
          data: {
            symbolImageUrl,
            wordImageUrl,
          },
        });
        console.log(`✅ עודכן: ${exists.nameHebrew} -> סמל: ${mapping.symbol}, מילה: ${mapping.word}`);
        updatedCount++;
      } else {
        console.warn(`⚠️ לא נמצא טעם עם מזהה: ${taamId}`);
      }
    }
  }

  console.log(`🎉 סיום: עודכנו בהצלחה ${updatedCount} רשומות טעמים עם תמונות HD.`);
}

main()
  .catch((e) => {
    console.error('❌ שגיאה בעדכון התמונות:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

