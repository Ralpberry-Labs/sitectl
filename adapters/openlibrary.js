// Open Library: books, editions and authors.

export default {
  site: 'openlibrary',
  title: 'Open Library',
  domain: 'openlibrary.org',
  description: 'Search books and authors, look up editions by ISBN',
  commands: {
    search: {
      description: 'Search books by title, author or keyword',
      args: [
        { name: 'query', positional: true, required: true, help: 'Search text' },
        { name: 'author', type: 'string', help: 'Filter by author name' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 100, help: 'Number of books' },
      ],
      columns: ['title', 'author', 'year', 'editions', 'rating', 'url'],
      examples: ['"the hobbit" --limit 3', 'dune --author herbert --limit 3'],
      pipeline: [
        {
          fetch: {
            url: 'https://openlibrary.org/search.json',
            query: { q: '{{ args.query }}', author: '{{ args.author }}', limit: '{{ args.limit }}', fields: 'key,title,author_name,first_publish_year,edition_count,ratings_average,isbn' },
          },
        },
        { select: 'docs' },
        {
          map: {
            title: '{{ item.title }}',
            author: '{{ join(slice(item.author_name, 0, 3)) }}',
            year: '{{ item.first_publish_year ?? "" }}',
            editions: '{{ item.edition_count ?? 0 }}',
            rating: '{{ item.ratings_average ? round(item.ratings_average, 2) : "" }}',
            isbn: '{{ first(item.isbn) ?? "" }}',
            url: '{{ "https://openlibrary.org" + item.key }}',
          },
        },
      ],
    },
    book: {
      description: 'Edition details by ISBN',
      args: [{ name: 'isbn', positional: true, required: true, help: 'ISBN-10 or ISBN-13' }],
      examples: ['9780261103344'],
      pipeline: [
        { fetch: { url: 'https://openlibrary.org/api/books', query: { bibkeys: 'ISBN:{{ replace(args.isbn, "-", "") }}', format: 'json', jscmd: 'data' } } },
        { value: '{{ first(values(data)) }}' },
        { assert: { expr: 'data', message: 'No book with ISBN {{ args.isbn }}' } },
        {
          value: {
            title: '{{ data.title }}',
            subtitle: '{{ data.subtitle ?? "" }}',
            authors: '{{ join(pluck(data.authors, "name")) }}',
            publishers: '{{ join(pluck(data.publishers, "name")) }}',
            published: '{{ data.publish_date ?? "" }}',
            pages: '{{ data.number_of_pages ?? "" }}',
            subjects: '{{ join(slice(pluck(data.subjects, "name"), 0, 8)) }}',
            cover: '{{ data.cover?.large ?? "" }}',
            url: '{{ data.url }}',
          },
        },
      ],
    },
    author: {
      description: 'Search authors',
      args: [
        { name: 'query', positional: true, required: true, help: 'Author name' },
        { name: 'limit', type: 'int', default: 10, min: 1, max: 100, help: 'Number of authors' },
      ],
      columns: ['name', 'born', 'died', 'works', 'top_work', 'url'],
      examples: ['tolkien --limit 3'],
      pipeline: [
        { fetch: { url: 'https://openlibrary.org/search/authors.json', query: { q: '{{ args.query }}', limit: '{{ args.limit }}' } } },
        { select: 'docs' },
        {
          map: {
            name: '{{ item.name }}',
            born: '{{ item.birth_date ?? "" }}',
            died: '{{ item.death_date ?? "" }}',
            works: '{{ item.work_count ?? 0 }}',
            top_work: '{{ item.top_work ?? "" }}',
            url: '{{ "https://openlibrary.org/authors/" + item.key }}',
          },
        },
      ],
    },
  },
};
