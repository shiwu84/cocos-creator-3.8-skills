// Minimal Cocos Creator 3.8.8 declaration fixture for self-eval
declare module 'cc' {
    export class Node {
        name: string;
        setPosition(x: number, y: number, z?: number): void;
    }
    export class Component {
        node: Node;
    }
    export class Camera extends Component {}
    export class Rect {
        constructor(x?: number, y?: number, width?: number, height?: number);
    }
}
