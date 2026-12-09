// Recipes from TheMealDB (free public test key "1").

const API = 'https://www.themealdb.com/api/json/v1/1';
const ingredients = '{{ join(compact(range(1, 21).map(i => trim(item["strIngredient" + i] ?? "") ? trim((item["strMeasure" + i] ?? "") + " " + item["strIngredient" + i]) : null)), "; ") }}';
const meal = {
  id: '{{ item.idMeal }}',
  name: '{{ item.strMeal }}',
  category: '{{ item.strCategory ?? "" }}',
  cuisine: '{{ item.strArea ?? "" }}',
  ingredients,
  instructions: '{{ squish(item.strInstructions) }}',
  video: '{{ item.strYoutube ?? "" }}',
  url: 'https://www.themealdb.com/meal/{{ item.idMeal }}',
};
const COLUMNS = ['id', 'name', 'category', 'cuisine', 'url'];

export default {
  site: 'meals',
  title: 'TheMealDB',
  domain: 'themealdb.com',
  description: 'Recipes: search, random ideas, cook-with-what-you-have',
  commands: {
    search: {
      description: 'Search recipes by name',
      args: [
        { name: 'query', positional: true, required: true, help: 'Dish name' },
        { name: 'limit', type: 'int', default: 10, min: 1, help: 'Number of recipes' },
      ],
      columns: COLUMNS,
      examples: ['arrabiata', 'curry --limit 3'],
      pipeline: [
        { fetch: { url: `${API}/search.php`, query: { s: '{{ args.query }}' } } },
        { value: '{{ data.meals ?? [] }}' },
        { map: meal },
        { limit: '{{ args.limit }}' },
      ],
    },
    recipe: {
      description: 'Full recipe with ingredients and instructions',
      args: [{ name: 'id', positional: true, required: true, help: 'Meal id (from search) or exact name' }],
      columns: ['name', 'category', 'cuisine', 'ingredients', 'instructions'],
      examples: ['52771', '"spicy arrabiata penne"'],
      pipeline: [
        { fetch: { url: `${API}/{{ test(args.id, "^\\\\d+$") ? "lookup.php" : "search.php" }}`, query: { i: '{{ test(args.id, "^\\\\d+$") ? args.id : "" }}', s: '{{ test(args.id, "^\\\\d+$") ? "" : args.id }}' } } },
        { assert: { expr: 'len(data.meals) > 0', message: 'No recipe "{{ args.id }}"' } },
        { value: '{{ data.meals.slice(0, 1) }}' },
        { map: meal },
        { value: '{{ data[0] }}' },
      ],
    },
    random: {
      description: 'A random recipe',
      args: [],
      columns: ['name', 'category', 'cuisine', 'ingredients', 'url'],
      examples: [''],
      pipeline: [
        { fetch: { url: `${API}/random.php`, cache: 0 } },
        { value: '{{ data.meals }}' },
        { map: meal },
        { value: '{{ data[0] }}' },
      ],
    },
    ingredient: {
      description: 'Recipes that use an ingredient (or filter by --category / --cuisine)',
      args: [
        { name: 'ingredient', positional: true, help: 'Main ingredient, e.g. chicken_breast or salmon' },
        { name: 'category', type: 'string', help: 'Category instead, e.g. Seafood, Vegan, Dessert' },
        { name: 'cuisine', type: 'string', help: 'Cuisine instead, e.g. Italian, Japanese' },
        { name: 'limit', type: 'int', default: 20, min: 1, help: 'Number of recipes' },
      ],
      columns: ['id', 'name', 'url'],
      examples: ['salmon --limit 3', '--cuisine Japanese --limit 3'],
      pipeline: [
        { assert: { expr: 'args.ingredient || args.category || args.cuisine', message: 'Give an ingredient, --category or --cuisine' } },
        { fetch: { url: `${API}/filter.php`, query: { i: '{{ args.category || args.cuisine ? "" : replace(args.ingredient, " ", "_") }}', c: '{{ args.category }}', a: '{{ args.category ? "" : args.cuisine }}' } } },
        { value: '{{ data.meals ?? [] }}' },
        { map: { id: '{{ item.idMeal }}', name: '{{ item.strMeal }}', url: 'https://www.themealdb.com/meal/{{ item.idMeal }}' } },
        { limit: '{{ args.limit }}' },
      ],
    },
  },
};
