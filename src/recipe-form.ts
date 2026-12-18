import { SECTIONS } from './card'
import { RECIPE_LIMITS, RecipeError, validateRecipe, type Recipe } from './recipes'

/**
 * The custom-service editor is a plain form: the other headers one per line (`Name: value`), and
 * for each request its address and its fields one per line (`section | label | path`). These turn
 * it into a recipe and back.
 */
export interface RecipeFormValues {
  name: string
  authType: 'bearer' | 'header' | 'basic'
  authHeader: string
  authUser: string
  headers: string
  requests: { url: string; fields: string }[]
}

export const REQUEST_SLOTS = RECIPE_LIMITS.requests

export function emptyRecipeForm(): RecipeFormValues {
  return {
    name: '',
    authType: 'bearer',
    authHeader: '',
    authUser: '',
    headers: '',
    requests: Array.from({ length: REQUEST_SLOTS }, () => ({ url: '', fields: '' })),
  }
}

export function recipeFormValues(recipe: Recipe): RecipeFormValues {
  const values = emptyRecipeForm()
  values.name = recipe.name
  values.authType = recipe.auth.type
  if (recipe.auth.type === 'header') values.authHeader = recipe.auth.name
  if (recipe.auth.type === 'basic') values.authUser = recipe.auth.user
  values.headers = recipe.headers.map((header) => `${header.name}: ${header.value}`).join('\n')
  recipe.requests.forEach((request, index) => {
    values.requests[index] = {
      url: request.url,
      fields: request.fields
        .map((field) => `${field.section} | ${field.label} | ${field.path}`)
        .join('\n'),
    }
  })
  return values
}

/** Reads the editor's form into a recipe, or throws a `RecipeError` saying what to fix. */
export function recipeFromForm(form: FormData, id: string): Recipe {
  const read = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : ''
  }
  const authType = read('authType')
  const auth =
    authType === 'header'
      ? { type: 'header', name: read('authHeader') }
      : authType === 'basic'
        ? { type: 'basic', user: read('authUser') }
        : { type: authType }
  const headers = lines(read('headers')).map((line, index) => {
    const colon = line.indexOf(':')
    if (colon < 1)
      throw new RecipeError(`Other headers, line ${index + 1}: write it as Name: value.`)
    return { name: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() }
  })
  const requests = Array.from({ length: REQUEST_SLOTS }, (_, index) => ({
    url: read(`url${index}`).trim(),
    fields: read(`fields${index}`),
  }))
    .filter((request) => request.url !== '' || request.fields.trim() !== '')
    .map((request, index) => ({
      url: request.url,
      fields: lines(request.fields).map((line, row) => {
        const parts = line.split('|').map((part) => part.trim())
        const where = `Request ${index + 1}, fields line ${row + 1}`
        if (parts.length !== 3)
          throw new RecipeError(`${where}: write it as section | label | path.`)
        const section = parts[0]!.toLowerCase()
        if (!(SECTIONS as readonly string[]).includes(section)) {
          throw new RecipeError(`${where}: the section is one of ${SECTIONS.join(', ')}.`)
        }
        return { section, label: parts[1], path: parts[2] }
      }),
    }))
  return validateRecipe({ name: read('name'), auth, headers, requests }, id)
}

function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
}
