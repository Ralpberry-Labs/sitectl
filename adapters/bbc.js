// BBC News via its public RSS feeds.

import { parseFeed } from './rss.js';

const SECTIONS = ['top', 'world', 'uk', 'business', 'politics', 'health', 'education', 'science', 'technology', 'entertainment', 'africa', 'asia', 'europe', 'latin-america', 'middle-east', 'us-canada'];

export default {
  site: 'bbc',
  title: 'BBC News',
  domain: 'bbc.co.uk',
  description: 'BBC News headlines by section',
  commands: {
    news: {
      description: 'Latest headlines from a BBC News section',
      args: [
        { name: 'section', choices: SECTIONS, default: 'top', help: 'Section' },
        { name: 'limit', type: 'int', default: 20, min: 1, max: 100, help: 'Number of stories' },
      ],
      columns: ['title', 'date', 'summary', 'url'],
      examples: ['--limit 5', '--section technology --limit 3', '--section world --limit 3'],
      pipeline: [
        {
          fetch: {
            url: '{{ args.section == "top" ? "https://feeds.bbci.co.uk/news/rss.xml" : ["africa", "asia", "europe", "latin-america", "middle-east", "us-canada"].includes(args.section) ? "https://feeds.bbci.co.uk/news/world/" + (args.section == "us-canada" ? "us_and_canada" : replace(args.section, "-", "_")) + "/rss.xml" : "https://feeds.bbci.co.uk/news/" + (args.section == "entertainment" ? "entertainment_and_arts" : args.section == "science" ? "science_and_environment" : args.section) + "/rss.xml" }}',
            as: 'text',
          },
        },
        ...parseFeed,
        { unique: 'url' },
        { sort: '-date' },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
