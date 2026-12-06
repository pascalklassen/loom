import { Form, Head } from '@inertiajs/react';
import { LoomLogo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** A Served Loom's sign-in page. Rendered without the app layout: a guest has no sidebar. */
export default function SignIn() {
    return (
        <>
            <Head title="Sign in" />
            <main className="flex min-h-svh flex-col items-center justify-center gap-8 bg-background px-6 text-foreground">
                <LoomLogo className="h-6" />
                <Form
                    action="/sign-in"
                    method="post"
                    resetOnError={['password']}
                    className="flex w-full max-w-xs flex-col gap-4"
                >
                    {({ errors, processing }) => (
                        <>
                            <h1 className="text-lg font-medium tracking-tight">Sign in</h1>
                            <div className="flex flex-col gap-2">
                                <Label htmlFor="email">Email</Label>
                                <Input
                                    id="email"
                                    name="email"
                                    type="email"
                                    autoComplete="username"
                                    autoFocus
                                    required
                                    aria-invalid={errors.email ? true : undefined}
                                />
                                {errors.email && <p className="text-sm text-destructive">{errors.email}</p>}
                            </div>
                            <div className="flex flex-col gap-2">
                                <Label htmlFor="password">Password</Label>
                                <Input
                                    id="password"
                                    name="password"
                                    type="password"
                                    autoComplete="current-password"
                                    required
                                    aria-invalid={errors.password ? true : undefined}
                                />
                                {errors.password && <p className="text-sm text-destructive">{errors.password}</p>}
                            </div>
                            <Button type="submit" disabled={processing}>
                                Sign in
                            </Button>
                        </>
                    )}
                </Form>
            </main>
        </>
    );
}
