# @aikitstudio/agul-production

Parts for apps that do long or paid work, with no framework: a task list, a check before a run, small forms and a voice cast table. In Vietnamese and English.

```ts
import { createReview, createTaskList } from '@aikitstudio/agul-production';

const list = createTaskList(host, { lang: 'en', onCancel, onRetry, onOpen, onReview });
list.setTasks(tasks);

const review = createReview(sheet, {
  title: 'Draw',
  fields: [{ key: 'variants', label: 'Variants', type: 'number', value: 1, min: 1, max: 16 }],
  onChange: async (values) => review.setQuote(await getQuote(values)),
  onConfirm: (fingerprint, values) => run(fingerprint, values),
  onClose: () => sheet.remove(),
});
```

- **`createTaskList`** shows progress and offers what each status allows. A paid request whose answer was lost is sent again only after a second yes.
- **`createReview`** shows the engine, calls, time, cost and every problem found. Errors block the run. A figure nobody knows is shown as "Not known", never as zero. Any change takes the old quote away, so the user can only accept what is on the screen.
  `extra` takes an element of the app itself, such as a cast; it stays in place while the estimate changes.
- **`createForm`** makes a form from a list of fields. `secret` fields are emptied once they are handed over.
- **`createCast`** picks a voice and a speed for each speaker.

The parts draw what they are given and report what the user did; the app does the work. Text is always inserted as text. Colours come from `--agul-prod-bg`, `-fg`, `-card`, `-line`, `-accent`, `-on-accent`, `-bad`, `-warn` and `-good`, and follow the system without them.
