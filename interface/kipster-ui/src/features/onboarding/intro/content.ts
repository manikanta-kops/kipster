/** The intro story. Plain words, no jargon. */

export interface Beat {
  id:
    | 'hello'
    | 'admin'
    | 'talk'
    | 'brief'
    | 'shape'
    | 'tools'
    | 'away'
    | 'charge'
    | 'end'
  title: string
  line: string
}

export const story: Beat[] = [
  {
    id: 'hello',
    title: 'Kipster',
    line: 'Your personal agentic system.',
  },
  {
    id: 'admin',
    title: 'Meet your admin kip.',
    line: 'One kip runs everything. It can see and change anything in Kipster. Just ask.',
  },
  {
    id: 'talk',
    title: 'Kips talk to each other.',
    line: 'They message each other when the work needs it, or when you ask them to.',
  },
  {
    id: 'brief',
    title: 'No endless questions.',
    line: 'A kip writes you a brief: one rich doc with what it found and what it needs from you.',
  },
  {
    id: 'shape',
    title: 'Shape it together.',
    line: 'Highlight, comment, pick answers, then submit it all at once.',
  },
  {
    id: 'tools',
    title: 'Connect your tools.',
    line: 'Gmail, Calendar, Slack, GitHub and 250 more. Kips use them to get real work done.',
  },
  {
    id: 'away',
    title: 'Kips keep working while you’re away.',
    line: 'Routines run on a schedule. Your admin kip checks in at 8:00 and 18:00.',
  },
  {
    id: 'charge',
    title: 'You stay in charge.',
    line: 'Kips act on their own. Anything sent in your name waits for your OK.',
  },
  {
    id: 'end',
    title: 'You set the direction.',
    line: 'Your kips do the work.',
  },
]

export const helloSub = 'A team of AI helpers, called kips, that work for you.'

export const adminAsks = [
  { text: 'Switch to a darker theme', result: 'Done. Obsidian is on.' },
  {
    text: 'Create a kip that handles my taxes',
    result: 'Tax Helper is ready in Personal.',
  },
  {
    text: 'What is everyone working on?',
    result: 'Planner: Berlin trip · Writer: newsletter · Researcher: idle',
  },
]

export const kipMessages = [
  {
    from: 'Planner',
    to: 'Researcher',
    text: 'Which museums are open on Tuesday?',
  },
  {
    from: 'Researcher',
    to: 'Planner',
    text: 'Museum Island is open 10:00 to 18:00. The Pergamon is closed.',
  },
]

export const brief = {
  title: 'Berlin, May 14 to 16',
  by: 'Planner',
  days: [
    ['Day 1', 'Arrive by train, walk through Kreuzberg'],
    ['Day 2', 'Museum Island, then dinner in Mitte'],
    ['Day 3', 'Tempelhof in the morning, train home at 17:40'],
  ],
  questions: [
    { q: 'Train or flight?', options: ['Train', 'Flight'], pick: 0 },
    { q: 'Budget per night?', options: ['€100', '€150', '€200'], pick: 1 },
  ],
  comment: 'Make day 2 lighter',
  submitted: 'Sent to Planner',
}

export const tools = [
  'Gmail',
  'Google Calendar',
  'Slack',
  'Notion',
  'GitHub',
  'Google Drive',
  'Linear',
  'Figma',
]

export const morningBrief = {
  title: 'Morning brief',
  text: '3 things need you today. The Berlin plan is ready.',
}

export const approval = {
  kip: 'Writer',
  detail: 'Subject: Berlin dates',
  allow: 'Approve',
}
