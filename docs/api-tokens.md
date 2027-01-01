# API tokens

A token lets a program of yours use the planner's API without your passcode: an iPhone app, a Shortcut, a script, a button on the wall.

## Make one

In the planner, open **Settings → API tokens**, say what the new one is for and press **Make a token**. It begins `sp_` and is shown only once, beside your planner's address, so copy it then. **Stop it** shuts out whatever uses it, at once.

Give every program its own token, so that you can stop one and leave the others.

|           | A token                                                                                                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Can**   | Read and change your tasks, goals, routines, events, focus timer, block lists, quotes and settings; export and import; hear about changes as they happen (`/live`); be a device of yours with its own star, and get push notifications as that device                    |
| **Can't** | Sign in, change the passcode, sign your other devices out, see, make or stop tokens (`403`), unless your passcode comes with that very request ([how](iphone-app.md#7-what-needs-the-passcode)); point the planner at another Supabase, or make a passkey, not even then |
| **Lasts** | Until you stop it, or sign its device out. Its device and push notifications go with it. "Sign out everywhere" leaves it working                                                                                                                                         |
| **Limit** | 1,200 requests a minute each, and 20 open live streams on the server                                                                                                                                                                                                     |

## Use it

Send it with every request:

```sh
curl https://planner.example.com/api/v1/tasks \
  -H "Authorization: Bearer sp_…" \
  -H "Content-Type: application/json" \
  -d '{ "name": "Water the plants", "due_date": "2027-01-04" }'
```

The answer is `201` with the task. Without a `due_date` it has no date, and you find it under **All**. Everything else the API can do is at `/api/v1/openapi.json` on your own address. A failure is `{ "error": { "code", "message" } }`: `401` for a token that is wrong or was stopped, `400` with the reason when something in the request isn't right.

## An iPhone app

It needs your planner's address and a token of its own, and nothing else. [What an iPhone app needs from the server](iphone-app.md) is for whoever builds one.

## A Shortcut that adds a task

1. Make a token, as above, and copy it.
2. In **Shortcuts**, make a new one with **Ask for Input** (Text, "What needs doing?").
3. Add **Get Contents of URL**. The address is `https://<your planner>/api/v1/tasks`, the method is **POST**.
4. Under **Headers**, add `Authorization` with `Bearer`, a space, and your token.
5. Under **Request Body**, choose **JSON** and add a text field `name` with the input from step 2.

For a task that is due today, add a second text field `due_date` with **Current Date** in the format `yyyy-MM-dd`.
