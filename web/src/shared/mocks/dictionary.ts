import type { DictionaryEntry } from '@/shared/api';

const wiktionary = (name: string, url: string) => ({
  name,
  url,
  license: 'CC BY-SA 4.0',
});

/** Rich demo entry for German "Haus". */
export const hausEntry: DictionaryEntry = {
  headword: 'Haus',
  lemma: null,
  form_of: null,
  lexemes: [
    {
      part_of_speech: 'noun',
      senses: [
        {
          definition: 'a building in which people live; house',
          examples: ['Das Haus ist groß.'],
          labels: [],
          synonyms: ['Gebäude', 'Wohnhaus'],
          antonyms: [],
          translated_examples: [
            {
              text: 'Sie wohnen in einem alten Haus am Fluss.',
              translation: 'Они живут в старом доме у реки.',
              source: 'Tatoeba',
            },
          ],
        },
        {
          definition: 'household, family',
          examples: [],
          labels: ['figurative'],
          synonyms: ['Heim'],
          antonyms: [],
          translated_examples: [],
        },
        {
          definition: 'a noble family, dynasty',
          examples: ['das Haus Habsburg'],
          labels: ['elevated'],
          synonyms: [],
          antonyms: [],
          translated_examples: [],
        },
      ],
    },
  ],
  source_url: 'https://en.wiktionary.org/wiki/Haus',
  synonyms: ['Gebäude', 'Heim'],
  antonyms: ['Ruine'],
  related: ['hausen'],
  derived: ['Hausaufgabe', 'Krankenhaus', 'Haustür'],
  collocations: ['nach Hause gehen', 'zu Hause sein', 'ein Haus bauen'],
  pronunciations: [
    {
      ipa: '/haʊ̯s/',
      region: 'Germany',
      audio_url: 'https://upload.wikimedia.org/wikipedia/commons/7/7e/De-Haus.ogg',
    },
    { ipa: '/hɔʊ̯s/', region: 'Austria', audio_url: null },
  ],
  etymology:
    'From Middle High German hūs, from Old High German hūs, from Proto-Germanic *hūsą. Cognate with English house and Dutch huis.',
  grammar: {
    gender: 'neuter',
    forms: [
      { form: 'das Haus', tags: ['nominative', 'singular'] },
      { form: 'des Hauses', tags: ['genitive', 'singular'] },
      { form: 'die Häuser', tags: ['nominative', 'plural'] },
    ],
  },
  examples: [
    {
      text: 'Ich gehe jetzt nach Hause.',
      translation: 'Я иду домой.',
      source: 'Tatoeba',
    },
    {
      text: 'Das Haus war ausverkauft.',
      translation: 'Зал был полон.',
      source: 'Tatoeba',
    },
  ],
  frequency: { source: 'wordfreq', band: 'very_common', zipf: 5.6 },
  sources: [
    wiktionary('Wiktionary', 'https://en.wiktionary.org/wiki/Haus'),
    { name: 'Tatoeba', url: 'https://tatoeba.org', license: 'CC BY 2.0 FR' },
    { name: 'wordfreq', url: null, license: 'CC BY-SA 4.0' },
  ],
  monolingual_lexemes: [],
};

/** Rich demo entry for French "maison". */
export const maisonEntry: DictionaryEntry = {
  headword: 'maison',
  lemma: null,
  form_of: null,
  lexemes: [
    {
      part_of_speech: 'noun',
      senses: [
        {
          definition: 'a building used as a dwelling; house, home',
          examples: ['Ils ont acheté une maison à la campagne.'],
          labels: [],
          synonyms: ['demeure', 'logis'],
          antonyms: [],
          translated_examples: [
            {
              text: 'Notre maison est près de la gare.',
              translation: 'Наш дом рядом с вокзалом.',
              source: 'Tatoeba',
            },
          ],
        },
        {
          definition: 'a business, firm',
          examples: [],
          labels: ['by extension'],
          synonyms: ['entreprise'],
          antonyms: [],
          translated_examples: [],
        },
      ],
    },
  ],
  source_url: 'https://en.wiktionary.org/wiki/maison',
  synonyms: ['demeure', 'logis'],
  antonyms: [],
  derived: ['maisonnette', 'maisonnée'],
  collocations: ['rentrer à la maison', 'maison de campagne'],
  pronunciations: [{ ipa: '/mɛ.zɔ̃/', region: 'France', audio_url: null }],
  etymology: 'From Old French maison, from Latin mansiō, from manēre "to remain".',
  grammar: {
    gender: 'feminine',
    forms: [
      { form: 'la maison', tags: ['singular'] },
      { form: 'les maisons', tags: ['plural'] },
    ],
  },
  examples: [],
  frequency: { source: 'wordfreq', band: 'very_common', zipf: 5.5 },
  sources: [wiktionary('Wiktionary', 'https://en.wiktionary.org/wiki/maison')],
  monolingual_lexemes: [],
};
