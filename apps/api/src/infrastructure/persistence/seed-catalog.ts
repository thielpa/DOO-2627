import type { Language } from "../../domain";

export type MultipleChoiceSeed = [
  question: string,
  correct: string,
  ...wrong: [string, string, string],
];

export interface TextEntrySeed {
  text: string;
  accepted: [string, ...string[]];
}

export interface WordOrderSeed {
  text: string;
  sentence: string;
}

export interface CatalogCategory {
  id: string;
  name: string;
  language: Language;
  multipleChoice: MultipleChoiceSeed[];
  textEntry: TextEntrySeed[];
  wordOrder: WordOrderSeed[];
}

// Starter catalog for learners of German: sentences, grammar and idioms
// TODO: Replace by better structure way of importing them.
export const catalog: CatalogCategory[] = [
  {
    id: "food",
    name: "Food & Drink",
    language: "DE",
    multipleChoice: [
      [
        'Translate: "Ich hätte gern ein Glas Wasser ohne Kohlensäure."',
        "I'd like a glass of still water.",
        "I have a glass of sparkling water.",
        "I would like a glass of water with ice.",
        "I had a glass of water without a straw.",
      ],
      ['Complete: "Kannst du mir bitte ___ Salz geben?"', "das", "die", "der", "dem"],
      [
        'What does "Das ist nicht mein Bier" really mean?',
        "That's not my problem.",
        "I don't drink beer.",
        "This beer isn't mine.",
        "I ordered something else.",
      ],
      [
        "Which sentence is correct?",
        "Wir essen heute Abend im Restaurant.",
        "Wir heute Abend essen im Restaurant.",
        "Heute Abend wir essen im Restaurant.",
        "Wir essen heute Abend im Restaurant gegessen.",
      ],
      [
        'Complete: "Der Kuchen schmeckt heute ___ als gestern."',
        "besser",
        "gut",
        "am besten",
        "guter",
      ],
      [
        'Translate: "The soup is too hot to eat."',
        "Die Suppe ist zu heiß zum Essen.",
        "Die Suppe ist so heiß für essen.",
        "Die Suppe hat zu heiß zu essen.",
        "Die Suppe ist zu warm, um sie zu kochen.",
      ],
      ['Complete: "Ich esse gern Brot ___ Butter."', "mit", "für", "von", "aus"],
      [
        'Translate: "Die Rechnung, bitte!"',
        "The bill, please!",
        "The menu, please!",
        "The order, please!",
        "A table, please!",
      ],
      [
        'What does "Das ist mir Wurst" really mean?',
        "I don't care.",
        "That's my sausage.",
        "I love sausages.",
        "That's too salty for me.",
      ],
      [
        'Complete: "Ich habe keinen Hunger, ich habe schon ___."',
        "gegessen",
        "geessen",
        "gegesst",
        "essen",
      ],
      [
        "Which sentence is correct?",
        "Möchtest du noch etwas trinken?",
        "Möchtest du trinken noch etwas?",
        "Möchtest noch du etwas trinken?",
        "Noch etwas möchtest trinken du?",
      ],
      ['Complete: "Wir haben keine Milch ___."', "mehr", "noch", "nicht", "schon"],
    ],
    textEntry: [
      { text: 'Translate with the article: "the bill"', accepted: ["die Rechnung"] },
      { text: 'Translate with the article: "the cheese"', accepted: ["der Käse"] },
      { text: 'Translate with the article: "the breakfast"', accepted: ["das Frühstück"] },
    ],
    wordOrder: [
      { text: 'Put in order: "I would like a coffee."', sentence: "Ich hätte gern einen Kaffee" },
      {
        text: 'Put in order: "We are eating in the restaurant tonight."',
        sentence: "Wir essen heute Abend im Restaurant",
      },
    ],
  },
  {
    id: "travel",
    name: "Travel",
    language: "DE",
    multipleChoice: [
      ['Complete: "Wir fahren morgen ___ Berlin."', "nach", "zu", "in", "bei"],
      [
        'Complete: "Ich habe meinen Koffer im Hotel ___."',
        "vergessen",
        "vergesst",
        "vergaß",
        "vergessene",
      ],
      [
        'Translate: "Wann fährt der nächste Zug nach München ab?"',
        "When does the next train to Munich leave?",
        "Where does the next train to Munich stop?",
        "When did the last train from Munich arrive?",
        "How long does the train to Munich take?",
      ],
      [
        'What does "Ich verstehe nur Bahnhof" really mean?',
        "I don't understand a thing.",
        "I only understand the train station.",
        "I'm looking for the station.",
        "I can read the timetable.",
      ],
      ['Complete: "Entschuldigung, wie komme ich ___ Flughafen?"', "zum", "zur", "zu den", "am"],
      [
        "Which sentence is correct?",
        "Gestern sind wir ans Meer gefahren.",
        "Gestern haben wir ans Meer gefahren.",
        "Gestern wir sind ans Meer gefahren.",
        "Gestern sind wir ans Meer gefahrt.",
      ],
      ['Complete: "Ich wohne ___ einem kleinen Hotel am Bahnhof."', "in", "an", "auf", "bei"],
      [
        'Translate: "Is this seat free?"',
        "Ist dieser Platz frei?",
        "Ist diese Platz frei?",
        "Hat dieser Platz frei?",
        "Gibt es dieser Platz frei?",
      ],
      [
        'What does "Hals- und Beinbruch!" mean?',
        "Good luck!",
        "Be careful on the stairs!",
        "Get well soon!",
        "Have a safe flight!",
      ],
      [
        'Complete: "Der Zug hat zwanzig Minuten ___."',
        "Verspätung",
        "Spätung",
        "Verspäten",
        "Zuspät",
      ],
      [
        "Which sentence is correct?",
        "Wir übernachten zwei Nächte in Hamburg.",
        "Wir übernachten zwei Nacht in Hamburg.",
        "Wir übernachten in zwei Nächte Hamburg.",
        "Wir übernachtet zwei Nächte in Hamburg.",
      ],
      ['Complete: "Im Sommer fliegen wir ___ USA."', "in die", "nach", "zu den", "in den"],
    ],
    textEntry: [
      { text: 'Translate with the article: "the train station"', accepted: ["der Bahnhof"] },
      {
        text: 'Translate with the article: "the ticket"',
        accepted: ["die Fahrkarte", "das Ticket"],
      },
      { text: 'Translate with the article: "the airport"', accepted: ["der Flughafen"] },
    ],
    wordOrder: [
      { text: 'Put in order: "When does the train leave?"', sentence: "Wann fährt der Zug ab" },
      { text: 'Put in order: "I am looking for the hotel."', sentence: "Ich suche das Hotel" },
    ],
  },
  {
    id: "everyday",
    name: "Everyday Life",
    language: "DE",
    multipleChoice: [
      [
        'Which reply fits "Wie geht es Ihnen?" in a formal situation?',
        "Danke, gut. Und Ihnen?",
        "Danke, gut. Und dir?",
        "Mir geht's um zehn Uhr.",
        "Ich gehe nach Hause.",
      ],
      [
        'Complete so it means "I\'m looking forward to the weekend": "Ich freue mich ___ das Wochenende."',
        "auf",
        "über",
        "für",
        "an",
      ],
      [
        'Translate: "Could you speak a bit more slowly, please?"',
        "Könnten Sie bitte etwas langsamer sprechen?",
        "Können Sie bitte etwas leiser sprechen?",
        "Könnten Sie bitte langsam sprechen gewesen?",
        "Sprechen Sie bitte noch einmal?",
      ],
      [
        'What does "Ich drücke dir die Daumen!" mean?',
        "I'll keep my fingers crossed for you!",
        "I'm pressing your button!",
        "Thumbs up, well done!",
        "Hold on tight!",
      ],
      [
        'Complete: "Wenn ich Zeit ___, würde ich dich besuchen."',
        "hätte",
        "habe",
        "hatte",
        "haben",
      ],
      [
        "Which sentence is correct?",
        "Ich weiß nicht, ob er heute kommt.",
        "Ich weiß nicht, ob er kommt heute.",
        "Ich weiß nicht, ob kommt er heute.",
        "Ich nicht weiß, ob er heute kommt.",
      ],
      ['Complete: "Ich stehe jeden Morgen um sieben Uhr ___."', "auf", "an", "ab", "aus"],
      [
        'What does "Da steppt der Bär" mean?',
        "That's where the party is.",
        "A bear is dancing there.",
        "That place is dangerous.",
        "It's very cold there.",
      ],
      [
        'Translate: "I have been living in Vienna for two years."',
        "Ich wohne seit zwei Jahren in Wien.",
        "Ich wohne vor zwei Jahren in Wien.",
        "Ich wohne für zwei Jahren in Wien.",
        "Ich bin seit zwei Jahre in Wien wohnen.",
      ],
      ['Complete: "Hast du Lust, heute Abend ins Kino ___ gehen?"', "zu", "um", "für", "zum"],
      [
        "Which sentence is correct?",
        "Am Wochenende räume ich meine Wohnung auf.",
        "Am Wochenende ich räume meine Wohnung auf.",
        "Am Wochenende aufräume ich meine Wohnung.",
        "Am Wochenende räume meine Wohnung ich auf.",
      ],
      [
        'Complete: "Gestern habe ich meinen Schlüssel ___."',
        "verloren",
        "verliert",
        "verlieren",
        "verlort",
      ],
    ],
    textEntry: [
      { text: 'Translate with the article: "the key"', accepted: ["der Schlüssel"] },
      { text: 'Translate with the article: "the weekend"', accepted: ["das Wochenende"] },
      {
        text: 'Translate: "thank you very much"',
        accepted: ["vielen Dank", "danke schön", "danke sehr"],
      },
    ],
    wordOrder: [
      { text: 'Put in order: "I get up at seven."', sentence: "Ich stehe um sieben Uhr auf" },
      { text: 'Put in order: "Tomorrow I have no time."', sentence: "Morgen habe ich keine Zeit" },
    ],
  },
  {
    id: "en-food",
    name: "Food & Drink",
    language: "EN",
    multipleChoice: [
      [
        'Translate into English: "Eu gostaria de um copo de água, por favor."',
        "I would like a glass of water, please.",
        "I like a glass water, please.",
        "I would liking water, please.",
        "I have a glass of water, please.",
      ],
      [
        'Complete: "She ___ breakfast at seven every morning."',
        "has",
        "have",
        "having",
        "had have",
      ],
      [
        'What does "piece of cake" mean?',
        "Something very easy.",
        "A very expensive meal.",
        "A kind of bread.",
        "A birthday party.",
      ],
      [
        "Which sentence is correct?",
        "There are some apples on the table.",
        "There is some apples on the table.",
        "There are an apple on the table.",
        "There be apples on the table.",
      ],
      ['Choose the opposite of "sweet".', "sour", "salty", "fresh", "soft"],
    ],
    textEntry: [
      { text: 'Type the past tense of "eat".', accepted: ["ate"] },
      { text: 'Type the plural of "potato".', accepted: ["potatoes"] },
      {
        text: 'Complete with one word: "Could I have the ___, please? I would like to pay."',
        accepted: ["bill", "check"],
      },
    ],
    wordOrder: [
      { text: 'Put in order: "Eu gostaria de um café."', sentence: "I would like a coffee" },
      {
        text: 'Put in order: "O que gostaria de beber?"',
        sentence: "What would you like to drink",
      },
    ],
  },
  {
    id: "en-travel",
    name: "Travel",
    language: "EN",
    multipleChoice: [
      [
        'Translate into English: "Onde fica a estação de comboios?"',
        "Where is the train station?",
        "When is the train station?",
        "How does the train station?",
        "Why is the train station?",
      ],
      ['Complete: "We arrived ___ the airport at noon."', "at", "in", "to", "on"],
      [
        'What does "a round trip" mean?',
        "A journey to a place and back.",
        "A trip around a city on foot.",
        "A journey with no destination.",
        "A trip that takes one hour.",
      ],
      [
        "Which sentence is correct?",
        "My flight leaves at six tomorrow.",
        "My flight leave at six tomorrow.",
        "My flight leaving at six tomorrow.",
        "My flight leaves in six tomorrow.",
      ],
      [
        "Choose the word for a place where trains stop.",
        "platform",
        "harbour",
        "runway",
        "junction",
      ],
    ],
    textEntry: [
      { text: 'Type the past tense of "fly".', accepted: ["flew"] },
      { text: 'Translate into English: "o bilhete"', accepted: ["the ticket"] },
      { text: 'Complete with one word: "Our train leaves ___ platform 4."', accepted: ["from"] },
    ],
    wordOrder: [
      { text: 'Put in order: "Quando parte o comboio?"', sentence: "When does the train leave" },
      { text: 'Put in order: "Estou à procura do hotel."', sentence: "I am looking for the hotel" },
    ],
  },
  {
    id: "en-everyday",
    name: "Everyday Life",
    language: "EN",
    multipleChoice: [
      [
        'Translate into English: "Podes ajudar-me, por favor?"',
        "Can you help me, please?",
        "Do you can help me, please?",
        "Can help me you, please?",
        "Are you help me, please?",
      ],
      ['Complete: "They ___ watching a film right now."', "are", "is", "be", "was"],
      [
        'What does "How are you doing?" mean?',
        "How are you?",
        "What work do you do?",
        "Where are you going?",
        "What did you make?",
      ],
      [
        "Which sentence is correct?",
        "I have lived here for two years.",
        "I live here since two years.",
        "I am living here for two years ago.",
        "I have live here two years.",
      ],
      ['Choose the past tense of "buy".', "bought", "buyed", "brought", "buys"],
    ],
    textEntry: [
      { text: 'Type the past tense of "go".', accepted: ["went"] },
      { text: 'Translate into English: "o fim de semana"', accepted: ["the weekend"] },
      {
        text: 'Translate into English: "muito obrigado"',
        accepted: ["thank you very much", "thanks a lot", "many thanks"],
      },
    ],
    wordOrder: [
      { text: 'Put in order: "Onde moras?"', sentence: "Where do you live" },
      { text: 'Put in order: "Que horas são?"', sentence: "What time is it" },
    ],
  },
];
