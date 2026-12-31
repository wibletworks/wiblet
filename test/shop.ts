// A plugin with made-up numbers over days, for trying dashboards.
import { definePlugin, periodInput, periodOf } from 'wiblet'

/** A shop that sold one thing on each of its last 40 days, and two on each day before. It only keeps 60. */
export const shop = () => {
  const [input, goesBack] = [periodInput(), 60]
  const sold = (given: object) => { const period = periodOf(given, { goesBack }); return { ...period, points: period.each.map((at, index) => ({ at, value: period.before + period.days - 1 - index < 40 ? 1 : 2 })) } }
  const total = (given: object) => sold(given).points.reduce((sum, { value }) => sum + value, 0)
  return definePlugin({ name: 'shop', title: 'Shop', data: {
    sold: { title: 'Sold', description: 'How many things people bought.', gives: 'number', goesBack, input, run: (_, given) => ({ value: total(given), note: sold(given).note }) },
    each_day: { title: 'Sold each day', description: 'How many things people bought on each day.', gives: 'days', goesBack, input, run: (_, given) => ({ points: sold(given).points }) },
    things: { title: 'What sold', description: 'What people bought.', gives: 'rows', goesBack, input, run: (_, given) => ({ columns: ['Thing', 'Sold'], rows: [['Hat', total(given)], ...(sold(given).before ? [] : [['Scarf', 1] as [string, number]])] }) },
    visitors: { title: 'Visitors', description: 'Ten people a day.', gives: 'number', goesBack, input, run: (_, given) => ({ value: sold(given).days * 10 }) },
    nobody: { title: 'Nobody', description: 'Nobody at all.', gives: 'number', run: () => ({ value: 0 }) },
    ever: { title: 'Ever', description: 'All of them.', gives: 'number', input: { days: { type: 'number', description: 'Days', optional: true }, before: { type: 'number', description: 'Before', optional: true } }, run: () => ({ value: 1 }) },
  } })
}
