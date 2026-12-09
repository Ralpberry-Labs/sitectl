// xkcd comics via the official JSON interface.

const comic = {
  num: '{{ data.num }}',
  title: '{{ data.safe_title }}',
  date: '{{ data.year + "-" + pad(data.month, 2, "0") + "-" + pad(data.day, 2, "0") }}',
  alt: '{{ data.alt }}',
  img: '{{ data.img }}',
  url: 'https://xkcd.com/{{ data.num }}/',
};
const COLUMNS = ['num', 'title', 'date', 'alt', 'img', 'url'];

export default {
  site: 'xkcd',
  title: 'xkcd',
  domain: 'xkcd.com',
  description: 'A webcomic of romance, sarcasm, math, and language',
  commands: {
    latest: {
      description: 'The newest comic',
      args: [],
      columns: COLUMNS,
      examples: [''],
      pipeline: [{ fetch: 'https://xkcd.com/info.0.json' }, { value: comic }],
    },
    comic: {
      description: 'A comic by number',
      args: [{ name: 'num', positional: true, required: true, type: 'int', min: 1, help: 'Comic number' }],
      columns: COLUMNS,
      examples: ['327', '927'],
      pipeline: [{ fetch: { url: 'https://xkcd.com/{{ args.num }}/info.0.json', okStatus: [404] } }, { assert: { expr: 'data && data.num', message: 'No comic #{{ args.num }}' } }, { value: comic }],
    },
    random: {
      description: 'A random comic',
      args: [],
      columns: COLUMNS,
      examples: [''],
      pipeline: [
        { fetch: 'https://xkcd.com/info.0.json' },
        { set: { n: '{{ floor(Math.random() * data.num) + 1 }}' } },
        { fetch: { url: 'https://xkcd.com/{{ vars.n == 404 ? 405 : vars.n }}/info.0.json' } },
        { value: comic },
      ],
    },
  },
};
