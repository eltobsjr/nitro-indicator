// Barra lateral (ex.: Dash to Panel à esquerda): empilha os itens da barra e quebra linha em vez de cortar.
// Quem avisa que a barra está vertical é o próprio CSS (-nitro-vertical); na horizontal nada muda.
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

// Chama depois de criar a caixa; os rótulos continuam podendo mudar de texto, sumir e voltar
export function followPanelOrientation(box, labels) {
    let vertical = false;

    const apply = () => {
        for (const label of labels) {
            label.x_align = vertical ? Clutter.ActorAlign.CENTER : Clutter.ActorAlign.FILL;
            const text = label.clutter_text;
            text.line_wrap = vertical;
            text.line_wrap_mode = vertical ? Pango.WrapMode.WORD_CHAR : Pango.WrapMode.WORD;
            text.ellipsize = vertical ? Pango.EllipsizeMode.NONE : Pango.EllipsizeMode.END;
        }
        box.orientation = vertical ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL;
    };

    box.connect('style-changed', () => {
        const now = box.get_theme_node().get_length('-nitro-vertical') > 0;
        if (now === vertical)
            return;
        vertical = now;
        apply();
    });
    // o Dash to Panel devolve as caixas para a horizontal enquanto mede a largura
    box.connect('notify::orientation', () => {
        if (vertical && box.orientation !== Clutter.Orientation.VERTICAL)
            box.orientation = Clutter.Orientation.VERTICAL;
    });

    return () => vertical;
}
