// Pokémon data from PokéAPI.

export default {
  site: 'pokemon',
  title: 'Pokémon (PokéAPI)',
  domain: 'pokeapi.co',
  description: 'Pokémon stats, types and abilities',
  commands: {
    pokemon: {
      description: 'Stats, types and abilities of a Pokémon',
      args: [{ name: 'name', positional: true, required: true, help: 'Name or National Dex number' }],
      columns: ['id', 'name', 'types', 'hp', 'attack', 'defense', 'sp_attack', 'sp_defense', 'speed', 'total'],
      examples: ['pikachu', '6'],
      pipeline: [
        { fetch: { url: 'https://pokeapi.co/api/v2/pokemon/{{ lower(trim(args.name)) | replace(" ", "-") | url_encode }}', okStatus: [404], as: 'auto' } },
        { assert: { expr: 'data && data.id', message: 'No Pokémon named "{{ args.name }}"' } },
        { set: { stat: '{{ data.stats.map(s => ({k: s.stat.name, v: s.base_stat})) }}' } },
        {
          value: {
            id: '{{ data.id }}',
            name: '{{ title(data.name) }}',
            types: '{{ join(data.types.map(t => t.type.name), "/") }}',
            hp: '{{ vars.stat.find(s => s.k == "hp").v }}',
            attack: '{{ vars.stat.find(s => s.k == "attack").v }}',
            defense: '{{ vars.stat.find(s => s.k == "defense").v }}',
            sp_attack: '{{ vars.stat.find(s => s.k == "special-attack").v }}',
            sp_defense: '{{ vars.stat.find(s => s.k == "special-defense").v }}',
            speed: '{{ vars.stat.find(s => s.k == "speed").v }}',
            total: '{{ sum(pluck(vars.stat, "v")) }}',
            abilities: '{{ join(data.abilities.map(a => a.ability.name + (a.is_hidden ? " (hidden)" : ""))) }}',
            height_m: '{{ data.height / 10 }}',
            weight_kg: '{{ data.weight / 10 }}',
            base_experience: '{{ data.base_experience }}',
            sprite: '{{ data.sprites?.front_default ?? "" }}',
          },
        },
      ],
    },
    type: {
      description: 'Type matchups: what a type is strong and weak against',
      args: [{ name: 'name', positional: true, required: true, help: 'Type, e.g. fire, water, dragon' }],
      columns: ['type', 'strong_against', 'weak_against', 'no_effect_on', 'resists', 'weak_to', 'immune_to', 'pokemon'],
      examples: ['fire', 'dragon'],
      pipeline: [
        { fetch: { url: 'https://pokeapi.co/api/v2/type/{{ lower(trim(args.name)) | url_encode }}', okStatus: [404], as: 'auto' } },
        { assert: { expr: 'data && data.id', message: 'No type named "{{ args.name }}"' } },
        {
          value: {
            type: '{{ data.name }}',
            strong_against: '{{ join(pluck(data.damage_relations.double_damage_to, "name")) }}',
            weak_against: '{{ join(pluck(data.damage_relations.half_damage_to, "name")) }}',
            no_effect_on: '{{ join(pluck(data.damage_relations.no_damage_to, "name")) }}',
            resists: '{{ join(pluck(data.damage_relations.half_damage_from, "name")) }}',
            weak_to: '{{ join(pluck(data.damage_relations.double_damage_from, "name")) }}',
            immune_to: '{{ join(pluck(data.damage_relations.no_damage_from, "name")) }}',
            pokemon: '{{ len(data.pokemon) }}',
          },
        },
      ],
    },
  },
};
