module Main exposing (main)

import Maze exposing (..)


main : Solution ()
main =
    program solution


walk : Action ()
walk =
    canMove
        |> andThen
            (\free ->
                if free then
                    move |> andThen (\_ -> walk)

                else
                    turnLeft
            )


solution : Action ()
solution =
    sequence [ walk, turnRight ]
