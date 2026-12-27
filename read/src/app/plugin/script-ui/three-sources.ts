import three_core from '../../../../node_modules/three/build/three.core.js?raw' with { loader: 'text' };
import three_module from '../../../../node_modules/three/build/three.module.js?raw' with { loader: 'text' };
import type { ScriptUiThreeModules } from './sandbox';

let modules: ScriptUiThreeModules | undefined;

/** 将已安装的 Three.js 嵌入沙箱，不向场景开放远程模块。 */
export function ReadThreeModules(): ScriptUiThreeModules {
    if (!modules) {
        const source = three_module.replaceAll("'./three.core.js'", "'three-core'");
        modules = {
            core: 'data:text/javascript;charset=utf-8,' + encodeURIComponent(three_core),
            module: 'data:text/javascript;charset=utf-8,' + encodeURIComponent(source),
        };
    }
    return modules;
}
