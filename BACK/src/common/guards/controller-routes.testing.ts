import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const SRC = resolve(__dirname, '../..');

function controllerFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return controllerFiles(path);
    return name.endsWith('.controller.ts') ? [path] : [];
  });
}

// Incluye los handlers que un controller hereda de una clase base.
function methodNames(proto: object): string[] {
  const names = new Set<string>();
  for (
    let p: object | null = proto;
    p && p !== Object.prototype;
    p = Object.getPrototypeOf(p) as object | null
  ) {
    Object.getOwnPropertyNames(p).forEach((name) => names.add(name));
  }
  return [...names];
}

export interface ControllerRoute {
  name: string;
  key: string;
  handler: object;
  controller: new (...args: never[]) => object;
}

/** Todos los endpoints de src, para los tests que recorren las rutas. */
export function controllerRoutes(): ControllerRoute[] {
  return controllerFiles(SRC).flatMap((file) => {
    const exports = require(file) as Record<string, unknown>; // eslint-disable-line @typescript-eslint/no-require-imports
    return Object.values(exports)
      .filter(
        (value): value is new (...args: never[]) => object =>
          typeof value === 'function' &&
          Reflect.hasMetadata(PATH_METADATA, value),
      )
      .flatMap((controller) => {
        const proto = controller.prototype as Record<string, unknown>;
        return methodNames(proto)
          .map((key) => [key, proto[key]] as const)
          .filter(
            ([, fn]) =>
              typeof fn === 'function' &&
              Reflect.getMetadata(METHOD_METADATA, fn) !== undefined,
          )
          .map(([key, handler]) => ({
            name: `${relative(SRC, file)} ${controller.name}.${key}`,
            key,
            handler: handler as object,
            controller,
          }));
      });
  });
}
